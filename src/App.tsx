import { ThemeProvider } from '@/shell/theme-provider';
import { AppShell } from '@/shell/app-shell';
import { Toaster } from '@/ui/sonner';

export default function App() {
  return (
    <ThemeProvider>
      <AppShell />
      <Toaster />
    </ThemeProvider>
  );
}
