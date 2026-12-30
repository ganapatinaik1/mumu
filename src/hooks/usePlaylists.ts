import type { QueryClient } from '@tanstack/react-query';
import type { Song } from '../types/music';
import { extractYTVideoId } from '../services/ytmusicClient';
import { streamYTMusicTrack } from '../services/songs';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getMyPlaylists,
  getPublicPlaylists,
  getPlaylistById,
  createPlaylist,
  addSongToPlaylist,
  removeSongFromPlaylist,
  deletePlaylist,
  updatePlaylist,
  uploadPlaylistCover,
  toggleFavorite,
  getFavoriteSongs,
  getUserFavoritesPlaylist,
  ensureFavoritesPlaylist,
} from '../services/playlists';

export const useMyPlaylists = (userId: string | undefined) => {
  return useQuery({
    queryKey: ['my_playlists', userId],
    queryFn: () => (userId ? getMyPlaylists(userId) : Promise.resolve([])),
    enabled: Boolean(userId),
  });
};

export const usePlaylistDetails = (playlistId: string | undefined) => {
  return useQuery({
    queryKey: ['playlist_details', playlistId],
    queryFn: () => (playlistId ? getPlaylistById(playlistId) : Promise.resolve(null)),
    enabled: Boolean(playlistId),
  });
};

export const useCreatePlaylist = (userId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, description, isPublic, coverFile }: { name: string; description?: string; isPublic?: boolean; coverFile?: File | null }) => {
      if (!userId) throw new Error('User not logged in');
      // 1. Create the playlist first (without cover)
      const playlist = await createPlaylist(userId, name, description, isPublic);
      // 2. Upload cover image if provided
      if (coverFile) {
        const coverUrl = await uploadPlaylistCover(coverFile, playlist.id);
        // 3. Update playlist with the cover URL
        await updatePlaylist(playlist.id, { cover_image_url: coverUrl });
        playlist.cover_image_url = coverUrl;
      }
      return playlist;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my_playlists', userId] });
    },
  });
};

// Provider rows have a video ID until their first library write. Only the
// server's song UUID can be used as a playlist or liked_songs foreign key.
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
async function librarySong(client:QueryClient,userId:string|undefined,song:Song) {
  if(!userId) throw new Error('Sign in to save songs');
  if(uuid.test(song.id)) return song;
  const video=extractYTVideoId(song.audio_url);
  if(!video) throw new Error('Missing recording ID');
  const saved=client.getQueryData<Song[]>(['favorite_songs',userId])?.find(
    row=>uuid.test(row.id) && extractYTVideoId(row.audio_url)===video);
  if(saved) return saved;
  return client.fetchQuery({
    queryKey:['library-track',userId,video],staleTime:1800000,retry:false,
    queryFn:async()=>{
      const row=await streamYTMusicTrack({id:video,title:song.title,artist:song.artist?.name||'Unknown Artist',
        duration:song.duration,thumbnail:song.cover_image_url,url:song.audio_url});
      if(!uuid.test(row.id)) throw new Error('Missing library song ID');
      return row;
    },
  });
}

export const useAddSongToPlaylist = (userId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ playlistId, song }: { playlistId: string; song: Song }) =>
      addSongToPlaylist(playlistId, (await librarySong(queryClient,userId,song)).id),
    onSuccess: (_, { playlistId }) => {
      queryClient.invalidateQueries({ queryKey: ['playlist_details', playlistId] });
      queryClient.invalidateQueries({ queryKey: ['my_playlists', userId] });
    },
  });
};

export const useRemoveSongFromPlaylist = (userId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ playlistId, songId }: { playlistId: string; songId: string }) =>
      removeSongFromPlaylist(playlistId, songId),
    onSuccess: (_, { playlistId }) => {
      queryClient.invalidateQueries({ queryKey: ['playlist_details', playlistId] });
      queryClient.invalidateQueries({ queryKey: ['my_playlists', userId] });
    },
  });
};

export const useDeletePlaylist = (userId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (playlistId: string) => deletePlaylist(playlistId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my_playlists', userId] });
      queryClient.invalidateQueries({ queryKey: ['public_playlists'] });
    },
  });
};

export const usePublicPlaylists = () => {
  return useQuery({
    queryKey: ['public_playlists'],
    queryFn: () => getPublicPlaylists(),
  });
};

export const useUpdatePlaylist = (userId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      playlistId,
      updates,
    }: {
      playlistId: string;
      updates: Partial<Pick<import('../types/music').Playlist, 'name' | 'description' | 'cover_image_url' | 'is_public'>>;
    }) => updatePlaylist(playlistId, updates),
    onSuccess: (_, { playlistId }) => {
      queryClient.invalidateQueries({ queryKey: ['playlist_details', playlistId] });
      queryClient.invalidateQueries({ queryKey: ['my_playlists', userId] });
      queryClient.invalidateQueries({ queryKey: ['public_playlists'] });
    },
  });
};

// ─── Favorites ─────────────────────────────────────────────────

const favoritesQuery=(userId:string|undefined)=>({
  queryKey:['favorite_songs',userId],
  queryFn:()=>userId?getFavoriteSongs(userId):Promise.resolve([] as Song[]),
  enabled:!!userId,staleTime:120000,
});

function favoriteKeys(rows:Song[]) {
  const ids=new Set<string>();
  for(const song of rows) {
    ids.add(song.id);
    const video=extractYTVideoId(song.audio_url);
    if(video) ids.add(video);
  }
  return ids;
}

export const useFavoriteSongIds=(userId:string|undefined)=>
  useQuery({...favoritesQuery(userId),select:favoriteKeys});

export const useFavoriteSongs=(userId:string|undefined)=>useQuery(favoritesQuery(userId));

export const useToggleFavorite = (userId: string | undefined) => {
  const client=useQueryClient();
  const key=['favorite_songs',userId];
  return useMutation({
    retry:false,
    mutationFn:async({song}:{song:Song})=>{
      if(!userId) throw new Error('Sign in to save songs');
      const row=await librarySong(client,userId,song);
      const liked=await toggleFavorite(userId,row.id);
      return {row,liked};
    },
    onSuccess:async({row,liked})=>{
      await client.cancelQueries({queryKey:key});
      client.setQueryData<Song[]>(key,previous=>{
        const rest=(previous??[]).filter(s=>s.id!==row.id);
        return liked?[row,...rest]:rest;
      });
      void client.invalidateQueries({queryKey:key});
      void client.invalidateQueries({queryKey:['my_playlists',userId]});
      void client.invalidateQueries({queryKey:['playlist_details']});
    },
  });
};

export const useFavoritesPlaylist = (userId: string | undefined) => {
  return useQuery({
    queryKey: ['favorites_playlist', userId],
    queryFn: () => (userId ? getUserFavoritesPlaylist(userId) : Promise.resolve(null)),
    enabled: Boolean(userId),
  });
};

export const useEnsureFavoritesPlaylist = (userId: string | undefined) => {
  return useMutation({
    mutationFn: () => {
      if (!userId) throw new Error('User not logged in');
      return ensureFavoritesPlaylist(userId);
    },
  });
};
