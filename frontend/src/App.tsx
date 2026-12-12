import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { ApiError } from "./api/client";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { installInspectionGuard } from "./engine/guard";
import { AppRoutes } from "./routes";
import { ThemeProvider } from "./theme/ThemeProvider";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: (failureCount, err) => {
        if (
          err instanceof ApiError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 408
        ) {
          return false;
        }
        return failureCount < 2;
      },
      retryDelay: 700,
    },
  },
});

export default function App() {
  useEffect(() => installInspectionGuard(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ErrorBoundary>
          <AppRoutes />
        </ErrorBoundary>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
