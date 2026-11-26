import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getResearchEvidence } from "@/functions/research.functions";
import { useAuth } from "@/hooks/use-auth";
export function useResearchEvidence() {
  const { user } = useAuth();
  const read = useServerFn(getResearchEvidence);
  return useQuery({
    queryKey: ["research-evidence", user?.id],
    queryFn: () => read(),
    enabled: Boolean(user),
    staleTime: 30000,
    refetchInterval: 30000,
  });
}
export type ResearchData = Awaited<ReturnType<typeof getResearchEvidence>>;
