-- ==============================================================================
-- Lumina Tabula Admin — Unified Lumina Desktop + Tabula Member Management
-- ------------------------------------------------------------------------------
-- Safe to run multiple times (100% idempotent) in:
--   Supabase Dashboard -> SQL Editor -> Paste & Run
--
-- What this adds:
-- 1. Allows authenticated Admins (verified via `public.is_admin()` RLS policy)
--    to read `public.desktop_devices` so Lumina Desktop subscribers & devices
--    appear directly inside the Tabula Admin Dashboard alongside Tabula users.
-- 2. Adds `public.admin_manage_lumina_device(...)` SECURITY DEFINER RPC so
--    Admins can promote, extend, set token quotas, revoke, or remove Lumina
--    Desktop users (even email-only Polar subscribers without a Tabula account)
--    with full audit logging in `public.admin_audit_logs`.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Allow authenticated Admins to read `public.desktop_devices` (RLS-gated)
-- ------------------------------------------------------------------------------
grant select on table public.desktop_devices to authenticated;

drop policy if exists "Admins can view desktop devices" on public.desktop_devices;
create policy "Admins can view desktop devices"
  on public.desktop_devices
  for select
  to authenticated
  using (public.is_admin());

-- ------------------------------------------------------------------------------
-- 2. Admin RPC to Promote / Revoke / Manage Lumina Desktop Users & Devices
-- ------------------------------------------------------------------------------
create or replace function public.admin_manage_lumina_device(
  p_email text default null,
  p_device_id text default null,
  p_action text default 'grant_pro_month',
  p_tier text default 'pro',
  p_days integer default 30,
  p_tokens integer default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin_id uuid := auth.uid();
  v_admin_email text;
  v_clean_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_clean_device text := nullif(trim(coalesce(p_device_id, '')), '');
  v_days integer := greatest(1, least(coalesce(p_days, 30), 3650));
  v_tier public.pricing_tier := case
    when lower(coalesce(p_tier, 'pro')) = 'enterprise' then 'enterprise'::public.pricing_tier
    when lower(coalesce(p_tier, 'pro')) = 'free' then 'free'::public.pricing_tier
    else 'pro'::public.pricing_tier
  end;
  v_tokens integer := greatest(0, least(coalesce(
    p_tokens,
    case when v_tier = 'enterprise' then 25000000 when v_tier = 'pro' then 5000000 else 20000 end
  ), 100000000));
  v_affected integer := 0;
  v_new_end timestamptz := timezone('utc'::text, now()) + make_interval(days => v_days);
begin
  if not public.is_admin() then
    raise exception 'Only administrators can manage Lumina Desktop users.'
      using errcode = '42501';
  end if;

  if v_clean_email is null and v_clean_device is null then
    raise exception 'Either email or device_id is required.'
      using errcode = '22023';
  end if;

  select email into v_admin_email from public.profiles where id = v_admin_id;

  if p_action in ('grant_pro_month', 'grant_enterprise_month', 'promote_pro') then
    update public.desktop_devices
       set status = 'active',
           tier = v_tier,
           tokens_remaining = v_tokens,
           current_period_end = v_new_end,
           updated_at = timezone('utc'::text, now())
     where (v_clean_email is not null and lower(email) = v_clean_email)
        or (v_clean_device is not null and device_id = v_clean_device);
    get diagnostics v_affected = row_count;

    -- If no desktop_devices row existed yet for this email, create an active placeholder row
    -- so signing in with this email in Lumina Desktop immediately restores Pro.
    if v_affected = 0 and v_clean_email is not null then
      insert into public.desktop_devices (
        device_id,
        email,
        tier,
        status,
        tokens_remaining,
        current_period_end
      ) values (
        'lum-admin-' || substr(md5(v_clean_email || clock_timestamp()::text), 1, 20),
        v_clean_email,
        v_tier,
        'active',
        v_tokens,
        v_new_end
      );
      v_affected := 1;
    end if;

  elsif p_action = 'extend_period' then
    update public.desktop_devices
       set status = 'active',
           current_period_end = greatest(coalesce(current_period_end, timezone('utc'::text, now())), timezone('utc'::text, now()))
             + make_interval(days => v_days),
           updated_at = timezone('utc'::text, now())
     where (v_clean_email is not null and lower(email) = v_clean_email)
        or (v_clean_device is not null and device_id = v_clean_device);
    get diagnostics v_affected = row_count;

  elsif p_action = 'set_tokens' then
    update public.desktop_devices
       set tokens_remaining = v_tokens,
           updated_at = timezone('utc'::text, now())
     where (v_clean_email is not null and lower(email) = v_clean_email)
        or (v_clean_device is not null and device_id = v_clean_device);
    get diagnostics v_affected = row_count;

  elsif p_action in ('revoke_lumina', 'downgrade_free', 'suspend') then
    update public.desktop_devices
       set status = 'revoked',
           tier = 'free',
           tokens_remaining = 0,
           current_period_end = timezone('utc'::text, now()) - interval '1 day',
           device_token_hash = null,
           updated_at = timezone('utc'::text, now())
     where (v_clean_email is not null and lower(email) = v_clean_email)
        or (v_clean_device is not null and device_id = v_clean_device);
    get diagnostics v_affected = row_count;

  elsif p_action = 'delete_device' then
    delete from public.desktop_devices
     where (v_clean_email is not null and lower(email) = v_clean_email)
        or (v_clean_device is not null and device_id = v_clean_device);
    get diagnostics v_affected = row_count;

  else
    raise exception 'Unsupported Lumina admin action: %', p_action
      using errcode = '22023';
  end if;

  -- Record in admin audit log if table exists
  begin
    insert into public.admin_audit_logs (
      admin_id,
      admin_email,
      action,
      target_email,
      details
    ) values (
      v_admin_id,
      v_admin_email,
      'lumina_' || p_action,
      v_clean_email,
      jsonb_build_object(
        'product', 'lumina',
        'device_id', v_clean_device,
        'tier', v_tier,
        'days', v_days,
        'tokens', v_tokens,
        'reason', p_reason,
        'affected_rows', v_affected
      )
    );
  exception when undefined_table then
    null;
  end;

  return jsonb_build_object(
    'ok', true,
    'action', p_action,
    'affected', v_affected,
    'email', v_clean_email,
    'device_id', v_clean_device
  );
end;
$$;

revoke all on function public.admin_manage_lumina_device(text, text, text, text, integer, integer, text)
  from public, anon;
grant execute on function public.admin_manage_lumina_device(text, text, text, text, integer, integer, text)
  to authenticated, service_role;
