import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { API_BASE_URL, AUTH_CHANGED_EVENT, getAuthToken } from './api';
import type { BrowsePageResult } from './ytBrowse';

type Options = Record<string, unknown>;
interface Bridge {
  run<T>(options: Options): Promise<T>;
  addListener(event:'friendState',callback:(event:{
    generation:string; status?:string; rtt?:number; playing?:boolean; ended?:boolean; snapshot?:unknown; target:number; revision:number;
    handled:boolean; action?:'init'|'heartbeat'; error?:number;
  })=>void):Promise<PluginListenerHandle>;
  addListener(event:'historyChanged', callback:(data:{account:string})=>void):Promise<PluginListenerHandle>;
}
export const data = registerPlugin<Bridge>('NativeData');
export const androidData = Capacitor.getPlatform()==='android' &&
  Capacitor.isPluginAvailable('NativeData') && API_BASE_URL==='https://mumu.undo.it';

function legacy(key:string) {
  try {
    const rows = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

// Restoring the local queue is not a control action in an active friendship.
export const restoredQueues = new WeakSet<object>();

let session: {account:string; ready:Promise<boolean>} | undefined;
if (androidData) window.addEventListener(AUTH_CHANGED_EVENT, () => {
  session = undefined;
  void data.run({op:'logout'}).catch(console.warn);
});

export function connect(account:string):Promise<boolean> {
  const token = getAuthToken();
  if (!androidData || !token || !account) return Promise.resolve(false);
  if (session) return session.account===account ? session.ready : Promise.resolve(false);
  const history = 'mumu:listens:'+account;
  const pending = 'mumu:pending-listens:'+account;
  const ready = data.run({op:'connect',account,token,history:legacy(history),pending:legacy(pending)})
    .then(()=>{
      if (getAuthToken()!==token) return false;
      localStorage.removeItem(history);
      localStorage.removeItem(pending);
      return true;
    }).catch(()=>false);
  session = {account,ready};
  return ready;
}

export async function profile<T>(account:string, op:string, args:Options={}):Promise<T> {
  if (!await connect(account) || session?.account!==account) throw new Error('Profile unavailable');
  return data.run<T>({...args,op,account});
}

export async function collection(account:string|undefined,key:string,load:()=>Promise<BrowsePageResult>) {
  if (!androidData || !account) return load();
  try {
    const result = await load();
    if (result.found) {
      const {cursor:_, ...value} = result;
      void profile(account,'page',{key,value}).catch(console.warn);
    }
    return result;
  } catch (error) {
    const cached = await profile<{value?:BrowsePageResult}>(account,'page',{key}).catch(()=>null);
    if (cached?.value) return cached.value;
    throw error;
  }
}
