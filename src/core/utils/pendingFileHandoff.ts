/**
 * In-memory file handoff from public landing/sources pages into `/workspace`.
 * Avoids sessionStorage size limits and lets guests drop any CSV/Excel file
 * on `/` and land straight in live analysis with zero signup wall.
 */

let pendingFiles: File[] = []

export function setPendingUploadFiles(files: File[]): void {
  pendingFiles = files.filter(Boolean)
}

export function consumePendingUploadFiles(): File[] {
  const next = pendingFiles
  pendingFiles = []
  return next
}

export interface BusinessSampleSpec {
  id: string
  label: string
  fileName: string
  summary: string
  csv: string
}

export const BUSINESS_SAMPLES: BusinessSampleSpec[] = [
  {
    id: 'sales-margins',
    label: 'Sales & Margins',
    fileName: 'sales_margins_2025.csv',
    summary: 'Regional revenue, COGS & gross margin',
    csv: [
      'month,region,segment,channel,units_sold,revenue_usd,cogs_usd,gross_margin_pct',
      '2025-07,North America,Enterprise,Direct,142,284000,62480,78.0',
      '2025-07,EMEA,Mid-Market,Organic,210,189000,54810,71.0',
      '2025-07,APAC,SMB,Paid,318,95400,42930,55.0',
      '2025-08,North America,Enterprise,Direct,158,316000,67940,78.5',
      '2025-08,EMEA,Mid-Market,Organic,228,205200,57456,72.0',
      '2025-08,APAC,SMB,Paid,295,88500,40710,54.0',
      '2025-09,North America,Enterprise,Direct,176,352000,73920,79.0',
      '2025-09,EMEA,Mid-Market,Organic,244,219600,60390,72.5',
      '2025-09,APAC,SMB,Paid,310,93000,41850,55.0',
      '2025-10,North America,Enterprise,Direct,194,388000,79540,79.5',
      '2025-10,EMEA,Mid-Market,Organic,265,238500,64395,73.0',
      '2025-10,APAC,SMB,Paid,332,99600,43824,56.0',
      '2025-11,North America,Enterprise,Direct,218,436000,87200,80.0',
      '2025-11,EMEA,Mid-Market,Organic,290,261000,69165,73.5',
      '2025-11,APAC,SMB,Paid,358,107400,46182,57.0',
      '2025-12,North America,Enterprise,Direct,246,492000,95940,80.5',
      '2025-12,EMEA,Mid-Market,Organic,315,283500,73710,74.0',
      '2025-12,APAC,SMB,Paid,380,114000,47880,58.0',
    ].join('\n'),
  },
  {
    id: 'ecommerce-skus',
    label: 'E-Commerce SKUs',
    fileName: 'ecommerce_sku_velocity.csv',
    summary: 'SKU pricing, sell-through & return rate',
    csv: [
      'sku,product_name,category,unit_price_usd,units_sold,stock_on_hand,return_rate_pct,margin_pct',
      'SKU-101,Merino Travel Jacket,Outerwear,189,1420,210,3.2,64.5',
      'SKU-102,All-Weather Shell,Outerwear,225,1180,165,2.8,66.0',
      'SKU-204,Trail Knit Runner,Footwear,148,1890,340,6.4,58.2',
      'SKU-208,Studio Leather Slip-On,Footwear,165,940,120,4.1,61.0',
      'SKU-312,Modular 28L Pack,Carry,175,1610,190,1.9,69.4',
      'SKU-319,Tech Organizer Pouch,Carry,48,2840,510,1.4,74.2',
      'SKU-405,Heavyweight Cotton Tee,Basics,42,3410,980,5.2,49.0',
      'SKU-411,Relaxed Chino Pant,Basics,98,1250,420,7.8,51.5',
    ].join('\n'),
  },
  {
    id: 'saas-cohorts',
    label: 'SaaS Cohorts',
    fileName: 'saas_cohort_retention.csv',
    summary: 'MRR expansion, churn & NRR by plan',
    csv: [
      'cohort_month,plan_tier,starting_accounts,retained_d90,starting_mrr_usd,ending_mrr_usd,nrr_pct',
      '2025-Q1,Enterprise,42,41,84000,99120,118.0',
      '2025-Q1,Growth,165,149,49500,53460,108.0',
      '2025-Q1,Starter,410,312,16400,14104,86.0',
      '2025-Q2,Enterprise,51,50,102000,123420,121.0',
      '2025-Q2,Growth,188,172,56400,62040,110.0',
      '2025-Q2,Starter,445,347,17800,15486,87.0',
      '2025-Q3,Enterprise,64,63,128000,157440,123.0',
      '2025-Q3,Growth,214,199,64200,71904,112.0',
      '2025-Q3,Starter,472,378,18880,16803,89.0',
    ].join('\n'),
  },
]

export function createSampleFile(sample: BusinessSampleSpec): File {
  return new File([sample.csv], sample.fileName, { type: 'text/csv' })
}
