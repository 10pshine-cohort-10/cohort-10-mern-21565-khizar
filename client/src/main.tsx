import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import App from './App';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('I could not find the application root.');
const client = new QueryClient();
const theme = createTheme({
  palette: { primary: { main: '#3356dc' }, text: { primary: '#192744' } },
  typography: {
    fontFamily: 'inherit',
    button: { textTransform: 'none', fontWeight: 650, fontSize: '1rem' },
  },
  shape: { borderRadius: 11 },
  components: { MuiButton: { defaultProps: { disableElevation: true } } },
});
const name = import.meta.env.VITE_APP_NAME || 'My Notes';
document.title = name;
const router = createBrowserRouter([
  { path: '*', element: <App name={name} /> },
]);
createRoot(root).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
