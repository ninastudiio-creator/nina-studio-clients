import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import Login from './pages/Login'
import SurveyHub from './pages/SurveyHub'
import SurveyEditor from './pages/SurveyEditor'
import SurveyResponses from './pages/SurveyResponses'
import DocumentEditor from './pages/DocumentEditor'
import PublicSurvey from './pages/PublicSurvey'
import SetPassword from './pages/SetPassword'
import Today from './crm/Today'
import Orders from './crm/Orders'
import Clients from './crm/Clients'
import ClientFile from './crm/ClientFile'
import Review from './crm/Review'
import Leads from './crm/Leads'
import Data from './crm/Data'
import Income from './crm/Income'
import WebDashboard from './crm/WebDashboard'
import MyWeek from './crm/MyWeek'
import WebClientFile from './crm/WebClientFile'
import WebProjects from './crm/WebProjects'
import ComingSoon from './crm/ComingSoon'

// The old website client page now lives in the CRM.
function OldClientRedirect() {
  const { clientId } = useParams()
  return <Navigate to={`/websites/${clientId}`} replace />
}

const crmRoutes = [
  ['/home', MyWeek],
  ['/crm', Today],
  ['/crm/orders', Orders],
  ['/crm/clients', Clients],
  ['/crm/clients/:clientId', ClientFile],
  ['/crm/review', Review],
  ['/crm/leads', Leads],
  ['/crm/data', Data],
  ['/crm/income', Income],
  ['/crm/products', () => <ComingSoon title="פיתוח מוצרים" text="כאן יחיו הרעיונות למוצרים חדשים: מגזין, מסגרות ואלבומים נוסטלגיים, מרעיון ועד שהם באוויר." />],
  ['/websites', WebDashboard],
  ['/websites/leads', () => <ComingSoon title="לידים · אתרים" text="כאן יופיעו הלידים של האתרים, בנפרד מהלידים של האלבומים." />],
  ['/websites/all', WebProjects],
  ['/websites/:clientId', WebClientFile],
]

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/set-password" element={<ProtectedRoute><SetPassword /></ProtectedRoute>} />
        <Route path="/survey/:token" element={<PublicSurvey />} />

        <Route path="/" element={<Navigate to="/home" replace />} />
        {crmRoutes.map(([path, Page]) => (
          <Route key={path} path={path} element={<ProtectedRoute><Page /></ProtectedRoute>} />
        ))}

        <Route path="/clients/:clientId" element={<OldClientRedirect />} />
        <Route
          path="/clients/:clientId/documents/:documentId"
          element={
            <ProtectedRoute>
              <DocumentEditor />
            </ProtectedRoute>
          }
        />
        <Route
          path="/clients/:clientId/survey"
          element={
            <ProtectedRoute>
              <SurveyHub />
            </ProtectedRoute>
          }
        />
        <Route
          path="/clients/:clientId/survey/new"
          element={
            <ProtectedRoute>
              <SurveyEditor isEditing={false} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/clients/:clientId/survey/edit"
          element={
            <ProtectedRoute>
              <SurveyEditor isEditing={true} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/clients/:clientId/survey/responses"
          element={
            <ProtectedRoute>
              <SurveyResponses />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
