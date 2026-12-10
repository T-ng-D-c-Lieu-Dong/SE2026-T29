import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { UnauthorizedError } from "./api/client";
import { ME_QUERY_KEY } from "./session";

/** A query client that goes back to the sign-in page when the session has ended. */
export function createQueryClient(): QueryClient {
  function signedOut(error: unknown): void {
    if (error instanceof UnauthorizedError) {
      queryClient.setQueryData(ME_QUERY_KEY, null);
    }
  }
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: signedOut }),
    mutationCache: new MutationCache({ onError: signedOut }),
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
        staleTime: 5_000,
      },
    },
  });
  return queryClient;
}
