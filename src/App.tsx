import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import CommandPalette from './components/CommandPalette';
import Layout from './components/Layout';
import QuickCapture from './components/QuickCapture';
import ShortcutsDialog from './components/ShortcutsDialog';
import { startAutoSync } from './lib/sync/scheduler';
import BookmarksPage from './pages/Bookmarks';
import NotesPage from './pages/Notes';
import SettingsPage from './pages/Settings';
import TodosPage from './pages/Todos';
import AssetsPage from './pages/Assets';
import CalendarPage from './pages/Calendar';
import ProjectDetailPage from './pages/ProjectDetail';
import ProjectsPage from './pages/Projects';
import ToolboxPage from './pages/Toolbox';
import AgentsPage from './pages/Agents';
import EphemeralPage from './pages/Ephemeral';
import { useUI } from './store/ui';

export default function App() {
  const theme = useUI((s) => s.theme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => startAutoSync(), []);

  return (
    <>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/todos" replace />} />
          <Route path="todos" element={<TodosPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="memories" element={<ProjectsPage key="memory" memory />} />
          <Route path="memories/:id" element={<ProjectDetailPage />} />
          <Route path="projects/:id" element={<ProjectDetailPage />} />
          <Route path="notes" element={<NotesPage />} />
          <Route path="bookmarks" element={<BookmarksPage />} />
          <Route path="calendar" element={<CalendarPage />} />
          <Route path="toolbox" element={<ToolboxPage />} />
          <Route path="assets" element={<AssetsPage />} />
          <Route path="agents" element={<AgentsPage />} />
          <Route path="ephemeral" element={<EphemeralPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/todos" replace />} />
        </Route>
      </Routes>
      <CommandPalette />
      <QuickCapture />
      <ShortcutsDialog />
    </>
  );
}
