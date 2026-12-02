import { useRouter } from '../../core/router'
import { ROUTES, userPath } from '../../core/router/paths'
import { useAuthUser, useUserSlug } from '../auth/useProfile'
import { Header } from '../header/Header'
import { Footer } from '../landing/components/Footer'
import { Hero } from '../landing/components/hero'
import { ResearchSources } from './ResearchSources'
import type { ReadyDatasetFile } from './types'

/**
 * Public `/sources` routed page.
 *
 * Allows anyone to browse free open research repositories (Kaggle, Hugging Face,
 * World Bank, Our World in Data, Zenodo, Data.gov) by folder/category and
 * open ready-to-query CSV files directly in the workspace.
 */
export function SourcesPage() {
  const { navigate } = useRouter()
  const user = useAuthUser()
  const userSlug = useUserSlug()
  const isSignedIn = Boolean(user && !user.is_anonymous)

  const navigateToWorkspace = () => {
    navigate(isSignedIn ? userPath('/workspace', userSlug) : ROUTES.workspace)
  }

  const scrollTo = (id: string) => {
    const element = document.getElementById(id)
    element?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleLoadDatasetFile = (file: ReadyDatasetFile) => {
    try {
      sessionStorage.setItem('tabula:pending-sample', `${file.fileUrl}::${file.fileName}`)
      navigate(isSignedIn ? userPath('/workspace', userSlug) : ROUTES.workspace)
    } catch {
      window.open(file.fileUrl, '_blank')
    }
  }

  return (
    <div className="sources-page-shell">
      <Header variant="page" />

      <Hero
        variant="sources"
        isAuthenticated={isSignedIn}
        onNavigateToApp={navigateToWorkspace}
        scrollTo={scrollTo}
      />

      <main id="sources-directory" className="sources-page-main">
        <ResearchSources hideHeroCard onLoadDatasetFile={handleLoadDatasetFile} />
      </main>

      <Footer />
    </div>
  )
}
