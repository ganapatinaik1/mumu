import {NativeBrowse,button,iconButton,type Section} from '../components/browse/NativeBrowse';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  User, Check, X, Camera, Loader2, ChevronRight,
  Settings, LogOut, Edit2, Star, ListMusic, Users, Radio,
} from 'lucide-react';
import { useAccentTheme } from '../contexts/AccentThemeContext';
import { useBackDismiss } from '../hooks/useBackDismiss';
import { useMyPlaylists, useFavoriteSongs } from '../hooks/usePlaylists';
import { useAuth } from '../hooks/useAuth';
import { useFriends, useFriendships, useRespondToFriendRequest } from '../hooks/useFriends';
import { updateUserProfile, uploadAvatar } from '../services/profile';

// ─── Settings Row ────────────────────────────────────────────
const Row: React.FC<{
  icon: React.ReactNode; label: string; sub?: string;
  onClick?: () => void; danger?: boolean; badge?: number;
}> = ({ icon, label, sub, onClick, danger, badge }) => (
  <motion.button
    whileTap={{ scale: 0.98 }}
    onClick={onClick}
    className="w-full flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors text-left"
  >
    <span className={`flex-shrink-0 ${danger ? 'text-red-400' : 'text-zinc-400'}`}>{icon}</span>
    <div className="flex-1 min-w-0">
      <p className={`text-[14px] font-medium ${danger ? 'text-red-400' : 'text-white'}`}>{label}</p>
      {sub && <p className="text-[11px] text-zinc-500">{sub}</p>}
    </div>
    {badge != null && badge > 0 && (
      <span className="bg-zinc-700 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
        {badge}
      </span>
    )}
    <ChevronRight className="h-4 w-4 text-zinc-600 flex-shrink-0" />
  </motion.button>
);

const Divider: React.FC = () => <div className="h-px bg-white/5 mx-4" />;

const SectionCard: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`mx-4 bg-neutral-900 rounded-2xl overflow-hidden border border-white/5 mb-3 ${className}`}>
    {children}
  </div>
);

// ─── Profile Page ────────────────────────────────────────────
export const Profile: React.FC = () => {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const nav = useNavigate();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [nativeEditor,setNativeEditor]=useState(false);
  const [editing, setEditing] = useState(false);
  const {accentRgb}=useAccentTheme();
  const {data:lists}=useMyPlaylists(user?.id);
  const {data:favorites}=useFavoriteSongs(user?.id);
  useBackDismiss(editing,()=>setEditing(false));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name || '');
      setBio(profile.bio || '');
      setAvatarUrl(profile.avatar_url || '');
    }
  }, [profile]);

  const { friends } = useFriends(user?.id ?? '');
  const { data: allFriendships = [] } = useFriendships(user?.id ?? '');
  const pendingReceived = allFriendships.filter(f => f.status === 'pending' && f.addressee_id === user?.id);
  const respondMut = useRespondToFriendRequest(user?.id ?? '');

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value='';
    if(file) await changePhoto(file);
  };

  const changePhoto=async(file:File)=>{
    if (!file || !user?.id) return;
    try {
      setUploadingAvatar(true);
      setErrorMsg(null);
      const url = await uploadAvatar(user.id, file);
      setAvatarUrl(url);
      await updateUserProfile(user.id, { avatar_url: url });
      await refreshProfile();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to upload image');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveProfile(displayName,bio);
  };

  const saveProfile=async(name:string,description:string)=>{
    if (!user?.id) return;
    setLoading(true); setErrorMsg(null);
    try {
      await updateUserProfile(user.id, {
        display_name: name.trim(),
        bio: description.trim(),
        avatar_url: avatarUrl,
      });
      await refreshProfile();
      setEditing(false);
      setNativeEditor(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  };

  function edit() {
    setDisplayName(profile?.display_name||'');
    setBio(profile?.bio||'');
    setErrorMsg(null);
    setEditing(true);
  }
  const sections:Section[]=[
    {title:'Library',preferences:[
      {icon:'favorites',title:'Favorites',value:favorites?.length.toString(),run:()=>nav('/library',{state:{tab:'favorites'}})},
      {icon:'playlists',title:'Playlists',value:lists?.filter(p=>!p.is_system).length.toString(),run:()=>nav('/library',{state:{tab:'my_playlists'}})},
    ]},
  ];
  if(pendingReceived.length) sections.push({title:'Friend requests',type:'people',items:pendingReceived.map(f=>({
    id:f.id,title:f.requester?.display_name||f.requester?.username||'Friend request',art:f.requester?.avatar_url,
    run:()=>f.requester?.username && nav('/user/'+encodeURIComponent(f.requester.username)),
    commands:[button('Accept',()=>respondMut.mutate({id:f.id,status:'accepted'})),
      button('Decline',()=>respondMut.mutate({id:f.id,status:'rejected'}))],
  }))});
  sections.push({title:'Friends · '+friends.length,type:'people',action:button('Find friends',()=>nav('/search',{state:{people:true}})),
    items:friends.map(({friend})=>({id:friend.id,title:friend.display_name||friend.username,art:friend.avatar_url,
      run:()=>nav('/user/'+encodeURIComponent(friend.username))}))},
    {preferences:[{icon:'listen',title:'Listen together',run:()=>nav('/sync')}]},
    {title:'Account',preferences:[{icon:'logout',title:'Sign out',run:()=>void signOut()}]});
  return (<>
    <input type="file" accept="image/*" ref={avatarInputRef} onChange={handleAvatarUpload} className="hidden"/>
    <NativeBrowse blocked={editing} page={{key:'profile',title:'You',buttons:[iconButton('settings','Settings',()=>nav('/settings'))],
      identity:{name:profile?.display_name||profile?.username||'You',handle:profile?.username?'@'+profile.username:'',
        photo:avatarUrl,bio:profile?.bio,draftName:profile?.display_name||'',
        editing:nativeEditor,busy:loading||uploadingAvatar,error:errorMsg,
        edit:()=>{setErrorMsg(null);setNativeEditor(true)},dismiss:()=>setNativeEditor(false),
        save:value=>{const {name,bio}=JSON.parse(value);void saveProfile(name,bio)},
        upload:value=>{
          const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));
          void changePhoto(new File([bytes],'avatar.jpg',{type:'image/jpeg'}));
        }},sections}}>{()=>(
    <div className="min-h-screen bg-black pb-32 pt-safe text-white">
      <header className="flex items-center justify-between px-4 py-3">
        <h1 className="text-2xl tracking-tight font-bold">You</h1>
        <button aria-label="Settings" onClick={()=>nav('/settings')} className="grid place-items-center size-10 bg-zinc-900 rounded-full"><Settings size={19}/></button>
      </header>
      <section className="mx-4 mb-5 rounded-[26px] p-5 border border-white/10"
        style={{background:'radial-gradient(ellipse at 0 0, rgba('+accentRgb+',.52), transparent 80%), #17171a'}}>
        <div className="flex gap-4 items-center">
          <button aria-label="Change profile photo" disabled={uploadingAvatar} onClick={()=>avatarInputRef.current?.click()}
            className="relative shrink-0 size-20 grid place-items-center rounded-full bg-black/30 ring-2 ring-white/25">
            {uploadingAvatar?<Loader2 className="animate-spin"/>:avatarUrl?
              <img src={avatarUrl} alt="" className="absolute inset-0 size-full object-cover rounded-full"/>:<User size={32}/>}
            <span className="absolute right-0 bottom-0 rounded-full p-1.5 bg-white text-black"><Camera size={14}/></span>
          </button>

          <div className="min-w-0 flex-1">
            <h2 className="text-[23px] leading-tight font-bold tracking-tight break-words">{profile?.display_name||profile?.username}</h2>
            <p className="text-sm text-white/65 truncate mt-1">@{profile?.username}</p>
          </div>
        </div>
        {profile?.bio && <p className="mt-4 text-sm text-white/80 whitespace-pre-wrap break-words">{profile.bio}</p>}
        <div className="flex gap-2 mt-5 text-xs font-semibold">
          <button onClick={edit} className="flex gap-2 items-center justify-center flex-1 py-2.5 bg-white text-black rounded-full">
            <Edit2 size={14}/>{editing?'Close editor':'Edit profile'}</button>
          <button onClick={()=>nav('/sync')} className="flex gap-2 items-center justify-center flex-1 py-2.5 bg-white/10 rounded-full">
            <Radio size={16}/>Listen together</button>
        </div>
      </section>
      {errorMsg && !editing && <p role="alert" className="px-5 mb-3 text-sm text-red-300">{errorMsg}</p>}
      {/* Pending friendship requests */}
      {pendingReceived.length > 0 && (
        <div className="mx-4 mb-3">
          <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-2 px-1">Friend Requests</p>
          <div className="bg-neutral-900 rounded-2xl border border-white/5 overflow-hidden divide-y divide-white/5">
            {pendingReceived.map(f => (
              <div key={f.id} className="flex items-center gap-3 p-3">
                <div className="w-9 h-9 rounded-full overflow-hidden bg-neutral-800 flex-shrink-0 flex items-center justify-center">
                  {f.requester?.avatar_url
                    ? <img src={f.requester.avatar_url} alt="" className="w-full h-full object-cover" />
                    : <User className="h-4 w-4 text-zinc-500" />
                  }
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{f.requester?.display_name || f.requester?.username}</p>
                  <p className="text-xs text-zinc-500">@{f.requester?.username}</p>
                </div>
                <div className="flex gap-1.5 flex-shrink-0">
                  <button
                    onClick={() => respondMut.mutate({ id: f.id, status: 'accepted' })}
                    className="w-8 h-8 rounded-full bg-zinc-700 flex items-center justify-center active:scale-95 transition-transform"
                  >
                    <Check className="h-4 w-4 text-white" />
                  </button>
                  <button
                    onClick={() => respondMut.mutate({ id: f.id, status: 'rejected' })}
                    className="w-8 h-8 rounded-full bg-neutral-800 flex items-center justify-center active:scale-95 transition-transform"
                  >
                    <X className="h-4 w-4 text-zinc-400" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mx-4 grid grid-cols-2 gap-3 mb-6">
        {[{label:'Favorites',icon:Star,count:favorites?.length,tab:'favorites'},
          {label:'Playlists',icon:ListMusic,count:lists?.filter(p=>!p.is_system).length,tab:'my_playlists'}].map(({label,icon:Icon,count,tab})=>
          <button key={tab} onClick={()=>nav('/library',{state:{tab}})} className="rounded-[20px] bg-zinc-900 text-left p-4 active:bg-zinc-800">
            <span className="flex justify-between items-center"><Icon size={20} className={tab==='favorites'?'text-amber-200':'text-sky-200'}/>
            <span className="font-bold text-xl">{count??'–'}</span></span>
            <span className="block text-sm font-semibold mt-2">{label}</span>
          </button>)}
      </div>
      <section className="mx-4 mb-6">
        <h2 className="font-bold text-lg flex gap-2 items-center mb-3"><Users size={18}/>Friends <span className="text-sm text-zinc-400">{friends.length}</span></h2>
        {friends.length===0 && <button onClick={()=>nav('/search')} className="text-sm text-zinc-300 rounded-full bg-zinc-900 px-4 py-2">Find friends</button>}
        <div className="flex gap-3 overflow-x-auto scrollbar-none">
          {friends.map(({friend})=><button key={friend.id} onClick={()=>nav('/user/'+encodeURIComponent(friend.username))} className="w-16 shrink-0">
            <span className="size-14 flex items-center justify-center rounded-full mx-auto bg-zinc-800 overflow-hidden">
              {friend.avatar_url?<img className="size-full object-cover" src={friend.avatar_url} alt=""/>:<User/>}</span>
            <span className="block text-xs truncate mt-2">{friend.display_name||friend.username}</span>
          </button>)}
        </div>
      </section>
      {/* Settings sections */}
      <div className="px-4 mb-2 mt-4">
        <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-2 px-1">Account</p>
      </div>
      <SectionCard>
        <Row icon={<Settings className="h-5 w-5" />} label="Settings" sub="Playback, storage and account" onClick={() => nav('/settings')} />
        <Divider />
        <Row icon={<LogOut className="h-5 w-5" />} label="Sign out" danger onClick={() => signOut()} />
      </SectionCard>
</div>)}
    </NativeBrowse>
      {/* Edit profile form */}
      {editing && (
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          className="fixed inset-0 z-[100] bg-black/80 flex items-end" onClick={()=>setEditing(false)}
        >
          <section role="dialog" aria-label="Edit profile" onClick={e=>e.stopPropagation()}
            className="w-full max-h-[90dvh] overflow-auto bg-[#17171c] rounded-t-3xl p-5 pb-10">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold">Edit profile</h2>
            <button aria-label="Close" onClick={()=>setEditing(false)}><X size={20}/></button>
          </div>
          <button disabled={uploadingAvatar} className="flex items-center text-sm gap-2 mb-4 py-2" onClick={()=>avatarInputRef.current?.click()}>
            <Camera size={18}/>{uploadingAvatar?'Uploading…':'Change photo'}</button>
          <form onSubmit={handleUpdate} className="flex flex-col gap-3">
            {errorMsg && <div className="p-3 rounded-xl bg-red-950/50 border border-red-500/30 text-red-300 text-xs">{errorMsg}</div>}
            <input
              value={displayName}
              onChange={e => setDisplayName(e.target.value)}
              disabled={loading || uploadingAvatar}
              placeholder="Display name"
              className="w-full px-4 py-3 bg-neutral-800 border border-white/8 rounded-xl text-white placeholder-zinc-600 text-sm focus:outline-none focus:border-zinc-500/60 transition-colors"
            />
            <textarea
              value={bio}
              onChange={e => setBio(e.target.value)}
              disabled={loading || uploadingAvatar}
              rows={2}
              placeholder="Your bio…"
              className="w-full px-4 py-3 bg-neutral-800 border border-white/8 rounded-xl text-white placeholder-zinc-600 text-sm focus:outline-none focus:border-zinc-500/60 transition-colors resize-none"
            />
            <button
              type="submit"
              disabled={loading || uploadingAvatar}
              className="py-3 rounded-xl bg-zinc-700 text-white font-semibold text-sm active:scale-[0.99] transition-transform disabled:opacity-50"
            >
              {loading ? 'Saving…' : 'Save Changes'}
            </button>
          </form>
          </section>
        </motion.div>
      )}

    </>);
 };
 export default Profile;
