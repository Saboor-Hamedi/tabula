import { useEffect, useState } from 'react'
import { useQuery, useRouter } from '../../../core/router'
import { postPath, ROUTES } from '../../../core/router/paths'
import { useIsAdmin } from '../../auth/useProfile'
import { PlusIcon } from '../../common/Icons'
import { Header } from '../../header/Header'
import { Footer } from '../../landing/components/Footer'
import { Hero } from '../../landing/components/hero'
import { Feed } from '../components/Feed'
import { PostEditModal } from '../components/PostEditModal'

/**
 * The public Posts index (`/posts`).
 *
 * A searchable, paginated list of everything administrators have published.
 * Search is driven from the global unified header search (`?q=...`).
 */

export interface InsightsProps {
  /** Tag carried over from a card, e.g. `/posts?tag=revenue`. */
  initialTag?: string | null
  onSignIn?: () => void
  onSignUp?: () => void
}

export function Insights({ initialTag = null, onSignIn, onSignUp }: InsightsProps) {
  const { navigate } = useRouter()
  const isAdmin = useIsAdmin()
  const query = useQuery()
  const urlTag = query.get('tag')
  const urlSearch = query.get('q')?.trim() ?? ''
  const [tag, setTag] = useState<string | null>(initialTag ?? urlTag)
  const [creatingPost, setCreatingPost] = useState(false)

  useEffect(() => {
    setTag(initialTag ?? urlTag)
  }, [initialTag, urlTag])

  const scrollTo = (id: string) => {
    const element = document.getElementById(id)
    element?.scrollIntoView({ behavior: 'smooth' })
  }

  const heroActions =
    isAdmin || tag || urlSearch ? (
      <>
        {isAdmin ? (
          <button
            type="button"
            className="landing-cta-btn landing-cta-primary landing-cta-lg landing-cta-sheen"
            onClick={() => setCreatingPost(true)}
          >
            <PlusIcon size={14} />
            <span>Create Post</span>
          </button>
        ) : null}
        {tag ? (
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => setTag(null)}
          >
            Tag: “{tag}” ×
          </button>
        ) : null}
        {urlSearch ? (
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => navigate(ROUTES.posts)}
          >
            Clear “{urlSearch}” ×
          </button>
        ) : null}
      </>
    ) : null

  return (
    <div className="shell-frame">
      <Header onSignIn={onSignIn} onSignUp={onSignUp} />

      <Hero variant="posts" scrollTo={scrollTo} actionSlot={heroActions} />

      <main id="posts-feed" className="insights-body" style={{ flex: 1 }}>
        <div className="shell-container">
          <Feed
            limit={12}
            tag={tag}
            search={urlSearch || null}
            paginate
            onClearFilters={() => {
              setTag(null)
              if (urlSearch) navigate(ROUTES.posts)
            }}
          />
        </div>
      </main>

      {creatingPost && isAdmin ? (
        <PostEditModal
          mode="create"
          onClose={() => setCreatingPost(false)}
          onCreated={(created) => {
            navigate(postPath(created.slug))
          }}
        />
      ) : null}

      <Footer />
    </div>
  )
}
