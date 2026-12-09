// Route map: public flows (registration, host approval, sandbox payment/inbox), advertiser & host portals,
// installer app, and the permission-aware control center.
import { Navigate, Route, Routes } from 'react-router-dom';
import Register from './pages/register/Register';
import { Home, HostApproval, Login, PayDone, PayUpdate, SandboxInbox, SandboxPay, SimpleShell } from './pages/public/Public';
import { lazy, Suspense } from 'react';
import { Empty, LinkButton, Loading } from './ui/kit';
// Staff-only screens (and their chart library) load on demand so public/mobile pages stay light.
const L = <T extends Record<string, any>>(f: () => Promise<T>, name: keyof T) => lazy(() => f().then((m) => ({ default: m[name] })));
const AdvertiserLayout = L(() => import('./pages/portal/Portal'), 'AdvertiserLayout');
const HostPortal = L(() => import('./pages/portal/Portal'), 'HostPortal');
const MeCard = L(() => import('./pages/portal/Portal'), 'MeCard');
const MeHome = L(() => import('./pages/portal/Portal'), 'MeHome');
const MeStats = L(() => import('./pages/portal/Portal'), 'MeStats');
const MeSubscription = L(() => import('./pages/portal/Portal'), 'MeSubscription');
const MeTracking = L(() => import('./pages/portal/Portal'), 'MeTracking');
const MeMore = L(() => import('./pages/portal/Portal'), 'MeMore');
const AdminLayout = L(() => import('./pages/admin/Layout'), 'AdminLayout');
const StaffLogin = L(() => import('./pages/admin/Layout'), 'StaffLogin');
const Dashboard = lazy(() => import('./pages/admin/Dashboard'));
const HostDetail = L(() => import('./pages/admin/Hosts'), 'HostDetail');
const HostsList = L(() => import('./pages/admin/Hosts'), 'HostsList');
const AdvertiserDetail = L(() => import('./pages/admin/Advertisers'), 'AdvertiserDetail');
const CardsList = L(() => import('./pages/admin/Cards'), 'CardsList');
const CardDetail = L(() => import('./pages/admin/Cards'), 'CardDetail');
const CardsGallery = L(() => import('./pages/admin/Gallery'), 'CardsGallery');
const AdvertisersList = L(() => import('./pages/admin/Advertisers'), 'AdvertisersList');
const Requests = L(() => import('./pages/admin/Advertisers'), 'Requests');
const Installations = L(() => import('./pages/admin/Ops'), 'Installations');
const InstallerApp = L(() => import('./pages/admin/Ops'), 'InstallerApp');
const Inventory = L(() => import('./pages/admin/Ops'), 'Inventory');
const PlaqueDetail = L(() => import('./pages/admin/Ops'), 'PlaqueDetail');
const PlaquesList = L(() => import('./pages/admin/Ops'), 'PlaquesList');
const CatalogList = L(() => import('./pages/admin/Catalog'), 'CatalogList');
const CategoryDetail = L(() => import('./pages/admin/Catalog'), 'CategoryDetail');
const Finance = L(() => import('./pages/admin/Finance'), 'Finance');
const Payouts = L(() => import('./pages/admin/Finance'), 'Payouts');
const Work = L(() => import('./pages/admin/Work'), 'Work');
const Messages = L(() => import('./pages/admin/Messages'), 'Messages');
const Audit = L(() => import('./pages/admin/System'), 'Audit');
const Settings = L(() => import('./pages/admin/System'), 'Settings');
const Users = L(() => import('./pages/admin/System'), 'Users');
const Providers = L(() => import('./pages/admin/System'), 'Providers');

function NotFound() {
  return <SimpleShell><Empty title="העמוד לא נמצא">הקישור שגוי או שפג תוקפו.</Empty><div className="text-center"><LinkButton to="/">לדף הבית</LinkButton></div></SimpleShell>;
}

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/register" element={<Register />} />
      <Route path="/register/:token" element={<Register />} />
      <Route path="/approve/:token" element={<HostApproval />} />
      <Route path="/sandbox/pay/:session" element={<SandboxPay />} />
      <Route path="/sandbox/inbox" element={<SandboxInbox />} />
      <Route path="/pay/update/:token" element={<PayUpdate />} />
      <Route path="/pay/done" element={<PayDone />} />
      <Route path="/login" element={<Login />} />
      <Route path="/staff" element={<StaffLogin />} />

      <Route path="/me" element={<AdvertiserLayout />}>
        <Route index element={<MeHome />} />
        <Route path="card" element={<MeCard />} />
        <Route path="tracking" element={<MeTracking />} />
        <Route path="stats" element={<MeStats />} />
        <Route path="subscription" element={<MeSubscription />} />
        <Route path="more" element={<MeMore />} />
      </Route>
      <Route path="/host" element={<HostPortal />} />
      <Route path="/installer" element={<InstallerApp />} />

      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="work" element={<Work />} />
        <Route path="hosts" element={<HostsList />} />
        <Route path="hosts/:id" element={<HostDetail />} />
        <Route path="advertisers" element={<AdvertisersList />} />
        <Route path="advertisers/:id" element={<AdvertiserDetail />} />
        <Route path="cards" element={<CardsList />} />
        <Route path="cards/:id" element={<CardDetail />} />
        <Route path="gallery" element={<CardsGallery />} />
        <Route path="requests" element={<Requests />} />
        <Route path="plaques" element={<PlaquesList />} />
        <Route path="plaques/:id" element={<PlaqueDetail />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="installations" element={<Installations />} />
        <Route path="catalog" element={<CatalogList />} />
        <Route path="catalog/:id" element={<CategoryDetail />} />
        <Route path="finance" element={<Finance />} />
        <Route path="payouts" element={<Payouts />} />
        <Route path="messages" element={<Messages />} />
        <Route path="settings" element={<Settings />} />
        <Route path="users" element={<Users />} />
        <Route path="audit" element={<Audit />} />
        <Route path="providers" element={<Providers />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
  );
}
