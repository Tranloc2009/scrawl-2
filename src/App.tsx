import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  Radar,
  Compass,
  Images,
  ClipboardCheck,
  Download,
  Activity,
  Moon,
  Sun,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { scoutApi, setAuthToken } from './services/api';
import type { AuthStatus, AuthUser, ViewKey } from './types/scout';
import { AuthGate } from './components/AuthGate';
import { OverviewView } from './views/OverviewView';
import { CampaignsView } from './views/CampaignsView';
import { ExplorerView } from './views/ExplorerView';
import { StoreDetailView } from './views/StoreDetailView';
import { ImageLibraryView } from './views/ImageLibraryView';
import { ValidationView } from './views/ValidationView';
import { ExportCenterView } from './views/ExportCenterView';
import { SystemMonitorView } from './views/SystemMonitorView';

const NAV_ITEMS: Array<{ key: ViewKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
  { key: 'campaigns', label: 'Tìm cửa hàng', icon: Radar },
  { key: 'explorer', label: 'Kết quả tìm kiếm', icon: Compass },
  { key: 'images', label: 'Thư viện ảnh', icon: Images },
  { key: 'validation', label: 'Kiểm tra dữ liệu', icon: ClipboardCheck },
  { key: 'export', label: 'Xuất dữ liệu', icon: Download },
  { key: 'monitor', label: 'Theo dõi hệ thống', icon: Activity },
];

const VIEW_LABELS: Record<ViewKey, string> = {
  overview: 'Tổng quan',
  campaigns: 'Tìm cửa hàng',
  explorer: 'Kết quả tìm kiếm',
  store_detail: 'Hồ sơ cửa hàng',
  images: 'Thư viện ảnh',
  validation: 'Kiểm tra dữ liệu',
  export: 'Xuất dữ liệu',
  monitor: 'Theo dõi hệ thống',
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeView, setActiveView] = useState<ViewKey>('overview');
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    scoutApi
      .getAuthStatus()
      .then((res) => {
        setAuthStatus(res);
        if (res.authenticated && res.user) setUser(res.user);
      })
      .catch(() => {
        setAuthStatus({
          setupRequired: true,
          envOverrideActive: false,
          authenticated: false,
          user: null,
        });
      });
  }, []);

  const handleOpenStore = (storeId: string) => {
    setSelectedStoreId(storeId);
    setActiveView('store_detail');
    setMobileNavOpen(false);
  };

  const handleNavigate = (view: ViewKey) => {
    setActiveView(view);
    setMobileNavOpen(false);
  };

  const handleLogout = async () => {
    try {
      await scoutApi.logout();
    } finally {
      setAuthToken(null);
      setUser(null);
      const next = await scoutApi.getAuthStatus().catch(() => null);
      if (next) setAuthStatus(next);
    }
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F7F4] dark:bg-[#111210] text-xs text-[#63615B]">
        Đang khởi động Localfit Scout…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        status={authStatus}
        onAuthenticated={(u) => {
          setUser(u);
          setAuthStatus((prev) => (prev ? { ...prev, setupRequired: false, authenticated: true, user: u } : prev));
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F7F4] dark:bg-[#111210] text-[#141413] dark:text-[#F2F1EC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-[#E5E3DC] dark:border-[#2A2D28] bg-white dark:bg-[#161815]">
        <div className="h-16 px-6 flex items-center border-b border-[#E5E3DC] dark:border-[#2A2D28]">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="font-editorial text-xl font-medium tracking-tight text-[#141413] dark:text-[#F2F1EC] whitespace-nowrap"
          >
            Localfit Scout
          </button>
        </div>

        <nav aria-label="Điều hướng chính" className="flex-1 p-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              activeView === item.key || (item.key === 'explorer' && activeView === 'store_detail');
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavigate(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#EEF2EE] dark:bg-[#222B23] text-[#2F4133] dark:text-[#B9D1BC]'
                    : 'text-[#63615B] dark:text-[#9C9A92] hover:bg-[#F5F4F0] dark:hover:bg-[#1E201D] hover:text-[#141413] dark:hover:text-[#F2F1EC]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E5E3DC] dark:border-[#2A2D28] space-y-3">
          <div className="px-2">
            <p className="text-xs font-medium text-[#141413] dark:text-[#F2F1EC] truncate">{user.displayName}</p>
            <p className="text-[11px] text-[#63615B] dark:text-[#9C9A92] truncate">
              {user.email} · {user.role}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#63615B] dark:text-[#9C9A92] hover:text-[#141413] dark:hover:text-[#F2F1EC] hover:bg-[#F5F4F0] dark:hover:bg-[#1E201D] rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-[#161815] border-r border-[#E5E3DC] dark:border-[#2A2D28] flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#E5E3DC] dark:border-[#2A2D28]">
              <span className="font-editorial text-xl font-medium">Localfit Scout</span>
              <button
                type="button"
                aria-label="Đóng menu"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-[#63615B]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavigate(item.key)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-[#EEF2EE] dark:bg-[#222B23] text-[#2F4133] dark:text-[#B9D1BC]'
                        : 'text-[#63615B] dark:text-[#9C9A92]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#E5E3DC] dark:border-[#2A2D28]">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#63615B]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar */}
        <header className="h-16 px-4 sm:px-8 border-b border-[#E5E3DC] dark:border-[#2A2D28] bg-white/90 dark:bg-[#161815]/90 backdrop-blur-xs flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Mở menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#141413] dark:text-[#F2F1EC]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Đường dẫn điều hướng" className="flex items-center gap-2 text-xs text-[#63615B] dark:text-[#9C9A92] truncate">
              <span>Scout</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-[#141413] dark:text-[#F2F1EC] truncate">
                {VIEW_LABELS[activeView]}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#63615B] dark:text-[#9C9A92] hover:text-[#141413] dark:hover:text-[#F2F1EC] border border-[#E5E3DC] dark:border-[#2A2D28] rounded-lg transition-colors whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Sáng' : 'Tối'}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeView}-${selectedStoreId || ''}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeView === 'overview' && (
                <OverviewView onNavigate={handleNavigate} onOpenStore={handleOpenStore} />
              )}
              {activeView === 'campaigns' && <CampaignsView onOpenStore={handleOpenStore} />}
              {activeView === 'explorer' && (
                <ExplorerView onOpenStore={handleOpenStore} onNavigate={handleNavigate} />
              )}
              {activeView === 'store_detail' && selectedStoreId && (
                <StoreDetailView
                  key={selectedStoreId}
                  storeId={selectedStoreId}
                  canSend={user.role === 'admin' || user.role === 'reviewer'}
                  onBack={() => handleNavigate('explorer')}
                />
              )}
              {activeView === 'images' && <ImageLibraryView onOpenStore={handleOpenStore} />}
              {activeView === 'validation' && <ValidationView onOpenStore={handleOpenStore} />}
              {activeView === 'export' && <ExportCenterView />}
              {activeView === 'monitor' && <SystemMonitorView />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
