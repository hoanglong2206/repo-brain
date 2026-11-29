import { useQuery } from '@tanstack/react-query';
import type { HealthResponseDto } from '@repo-brain/contracts';
import { API_ENDPOINTS, POLLING_INTERVALS } from '@/constant';
import { daemonAxios } from '@/lib/axios';
import { queryKeys } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';

export function useDaemonHealth() {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);

  return useQuery({
    queryKey: queryKeys.health(daemonUrl),
    queryFn: async (): Promise<HealthResponseDto> => {
      const { data } = await daemonAxios.get<HealthResponseDto>(API_ENDPOINTS.HEALTH);
      return data;
    },
    refetchInterval: POLLING_INTERVALS.HEALTH_MS,
  });
}
