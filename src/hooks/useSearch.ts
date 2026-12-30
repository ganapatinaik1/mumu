import { useQuery } from '@tanstack/react-query';
import { search } from '../services/search';

export const useSearch = (query: string, userId:string) =>
  useQuery({
    queryKey: ['search', userId, query],
    queryFn: ({signal}) => search(query,signal),
    enabled: !!query,
    staleTime: 30000,
    retry: false,
  });
