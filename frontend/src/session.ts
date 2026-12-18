import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchMe, logout } from "./api/auth";
import { goTo } from "./hashRoute";
import type { Account } from "./types";

export const ME_QUERY_KEY = ["me"] as const;

/** The signed-in account; data is null when nobody is signed in. */
export function useMe() {
  return useQuery({ queryKey: ME_QUERY_KEY, queryFn: fetchMe, staleTime: 60_000 });
}

/** Call after signing in or up: the app switches to the account's page. */
export function useSignedIn(): (account: Account) => void {
  const queryClient = useQueryClient();
  return (account) => {
    queryClient.setQueryData(ME_QUERY_KEY, account);
  };
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSettled: () => {
      // Whatever page they were on, everyone signed out lands on the home page.
      goTo("#/");
      queryClient.setQueryData(ME_QUERY_KEY, null);
      // Nothing of the previous account may stay in the cache for the next one.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_QUERY_KEY[0] });
    },
  });
}
