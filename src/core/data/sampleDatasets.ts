/**
 * Built-in realistic business sample datasets for instant 1-click workspace onboarding.
 *
 * Generated in memory as standard `File` objects so visitors can test DuckDB-WASM
 * queries, charts, and business playbooks in under a second with zero network calls.
 */

export interface SampleDatasetDef {
  id: 'ecommerce-revenue' | 'saas-mrr-churn' | 'retail-store-pnl'
  label: string
  shortLabel: string
  fileName: string
  description: string
  csv: string
}

export const SAMPLE_DATASETS: SampleDatasetDef[] = [
  {
    id: 'ecommerce-revenue',
    label: 'E-Commerce Revenue & Margins',
    shortLabel: 'E-Commerce Margins',
    fileName: 'ecommerce_revenue_margins_2026.csv',
    description: '18 SKUs across channels, regions, revenue, COGS, and return rates',
    csv: [
      'month,sku,product_name,category,channel,region,units_sold,unit_price,unit_cogs,revenue,gross_profit,return_rate_pct,ad_spend',
      '2026-01,SKU-101,Aero Standing Desk,Furniture,Direct Web,North America,142,540,265,76680,39050,2.1,6400',
      '2026-01,SKU-102,Ergo Mesh Chair Pro,Furniture,Direct Web,North America,210,390,175,81900,45150,3.4,7200',
      '2026-01,SKU-103,USB-C 4K Dock,Accessories,Amazon,North America,615,129,48,79335,49815,5.8,8900',
      '2026-01,SKU-104,Studio Monitor Light,Lighting,Direct Web,Europe,340,89,29,30260,20400,1.9,2800',
      '2026-01,SKU-105,Acoustic Desk Mat,Accessories,Shopify,Europe,780,45,14,35100,24180,1.2,2400',
      '2026-01,SKU-106,Dual Monitor Arm,Hardware,Amazon,APAC,295,149,64,43955,25075,4.6,4100',
      '2026-02,SKU-101,Aero Standing Desk,Furniture,Direct Web,North America,168,540,265,90720,46200,2.0,6900',
      '2026-02,SKU-102,Ergo Mesh Chair Pro,Furniture,Direct Web,Europe,185,390,178,72150,39220,3.8,6500',
      '2026-02,SKU-103,USB-C 4K Dock,Accessories,Amazon,North America,590,129,48,76110,47790,6.4,9400',
      '2026-02,SKU-104,Studio Monitor Light,Lighting,Direct Web,North America,410,89,29,36490,24600,1.7,3100',
      '2026-02,SKU-105,Acoustic Desk Mat,Accessories,Shopify,North America,840,45,14,37800,26040,1.1,2600',
      '2026-02,SKU-106,Dual Monitor Arm,Hardware,Amazon,Europe,315,149,64,46935,26775,5.1,4400',
      '2026-03,SKU-101,Aero Standing Desk,Furniture,Direct Web,North America,196,550,265,107800,55860,1.8,7400',
      '2026-03,SKU-102,Ergo Mesh Chair Pro,Furniture,Direct Web,North America,244,395,175,96380,53680,2.9,7800',
      '2026-03,SKU-103,USB-C 4K Dock,Accessories,Amazon,Europe,670,129,50,86430,52930,7.2,10800',
      '2026-03,SKU-104,Studio Monitor Light,Lighting,Direct Web,APAC,465,89,29,41385,27900,1.5,3300',
      '2026-03,SKU-105,Acoustic Desk Mat,Accessories,Shopify,North America,920,45,14,41400,28520,1.0,2750',
      '2026-03,SKU-106,Dual Monitor Arm,Hardware,Amazon,North America,360,149,64,53640,30600,4.9,4900',
    ].join('\n'),
  },
  {
    id: 'saas-mrr-churn',
    label: 'SaaS MRR & Customer Churn',
    shortLabel: 'SaaS MRR & Churn',
    fileName: 'saas_mrr_retention_2026.csv',
    description: 'Monthly recurring revenue, expansion, churn, CAC, and NPS by plan tier',
    csv: [
      'month,plan_tier,segment,active_accounts,new_mrr,expansion_mrr,churned_mrr,ending_mrr,logo_churn_pct,cac_usd,nps_score',
      '2026-01,Starter,SMB,420,8400,1200,3100,29400,5.2,210,34',
      '2026-01,Pro,Mid-Market,185,14800,4600,2400,55500,2.1,640,52',
      '2026-01,Enterprise,Enterprise,34,18000,9200,0,102000,0.0,3200,68',
      '2026-02,Starter,SMB,438,9100,1350,3400,30660,5.6,215,32',
      '2026-02,Pro,Mid-Market,201,16200,5400,2100,60300,1.8,620,55',
      '2026-02,Enterprise,Enterprise,37,21000,11500,1800,111000,0.8,3150,70',
      '2026-03,Starter,SMB,452,9600,1400,3950,31640,6.1,228,30',
      '2026-03,Pro,Mid-Market,224,18900,6800,1950,67200,1.5,595,58',
      '2026-03,Enterprise,Enterprise,41,24000,13800,0,123000,0.0,3100,72',
      '2026-04,Starter,SMB,460,9800,1500,4200,32200,6.4,240,29',
      '2026-04,Pro,Mid-Market,248,21400,8200,2100,74400,1.4,580,61',
      '2026-04,Enterprise,Enterprise,46,27500,16400,0,138000,0.0,2980,74',
    ].join('\n'),
  },
  {
    id: 'retail-store-pnl',
    label: 'Multi-Store Retail P&L',
    shortLabel: 'Retail Store P&L',
    fileName: 'retail_store_pnl_2026.csv',
    description: 'Outlet-level sales, rent, payroll, marketing spend, and net operating profit',
    csv: [
      'quarter,store_name,city,gross_sales,cogs,rent_usd,payroll_usd,marketing_usd,net_profit,foot_traffic,conversion_pct',
      '2026-Q1,Flagship SoHo,New York,485000,208550,62000,88000,24000,102450,41200,18.4',
      '2026-Q1,Marina Bay Hub,Singapore,412000,173040,54000,71000,19500,94460,36800,19.1',
      '2026-Q1,Shoreditch Loft,London,328000,144320,49000,66000,18000,50680,29400,15.8',
      '2026-Q1,Bangsar Village,Kuala Lumpur,246000,100860,24000,39000,12500,69640,31900,21.2',
      '2026-Q1,Downtown Austin,Austin,294000,129360,36000,55000,21000,52640,26100,16.5',
      '2026-Q2,Flagship SoHo,New York,532000,226100,62000,91000,26500,126400,45100,19.2',
      '2026-Q2,Marina Bay Hub,Singapore,458000,190070,54000,73500,21000,119430,39900,20.4',
      '2026-Q2,Shoreditch Loft,London,341000,153450,51000,68500,22000,46050,30100,15.2',
      '2026-Q2,Bangsar Village,Kuala Lumpur,289000,117045,24000,41000,14000,92955,36200,22.8',
      '2026-Q2,Downtown Austin,Austin,318000,138330,36000,57000,19500,67170,28900,17.4',
    ].join('\n'),
  },
]

export function buildSampleDatasetFile(id: SampleDatasetDef['id']): File {
  const sample = SAMPLE_DATASETS.find((item) => item.id === id) ?? SAMPLE_DATASETS[0]
  return new File([sample.csv], sample.fileName, { type: 'text/csv' })
}
