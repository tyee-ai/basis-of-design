import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Home } from './pages/Home';
import { Templates } from './pages/Templates';
import { TemplateDetail } from './pages/TemplateDetail';
import { ModuleView } from './pages/ModuleView';
import { Sites } from './pages/Sites';
import { SiteBodForm } from './pages/SiteBodForm';
import { ImportSiteBod } from './pages/ImportSiteBod';
import { Standards } from './pages/Standards';
import { RackTypes } from './pages/RackTypes';
import { Reachability } from './pages/Reachability';
import { SitePackage } from './pages/SitePackage';
import { DistributionReport } from './pages/DistributionReport';
import { RequireSession } from './components/RequireSession';

export default function App() {
  return (
    <BrowserRouter>
      <RequireSession>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="templates" element={<Templates />} />
          <Route path="templates/:id" element={<TemplateDetail />} />
          <Route
            path="templates/:id/modules/:moduleId"
            element={<ModuleView />}
          />
          <Route path="sites" element={<Sites />} />
          <Route path="sites/new" element={<SiteBodForm />} />
          <Route path="sites/import" element={<ImportSiteBod />} />
          <Route path="sites/:id/facility" element={<SitePackage kind="facility" />} />
          <Route path="sites/:id/network" element={<SitePackage kind="network" />} />
          <Route
            path="sites/:id/deployment"
            element={<SitePackage kind="deployment" />}
          />
          <Route
            path="sites/:id/procurement"
            element={<SitePackage kind="procurement" />}
          />
          <Route path="sites/:id/distribution" element={<DistributionReport />} />
          <Route path="sites/:id" element={<SiteBodForm />} />
          <Route
            path="standards"
            element={<Navigate to="/standards/network-plane-naming" replace />}
          />
          <Route path="standards/:section" element={<Standards />} />
          <Route path="rack-types" element={<RackTypes />} />
          <Route path="reachability" element={<Reachability />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      </RequireSession>
    </BrowserRouter>
  );
}
