import { activateReader, lockRememberedReader, readerSelection } from './import-reader.js';
import { localGet, localDelete, removeLocalIf, updateLocal } from './local.js';
import { newDeviceKey, encryptDeviceData, decryptDeviceData } from './private-device.js';

export function deviceReader(state, changed) {
  const tabs = new BroadcastChannel('kinday-reader-device');
  let binding = '', version = 0, pending;
  function storageKey() {
    return state.mode === 'firebase' && state.household && state.user?.uid
      ? 'reader-key:' + JSON.stringify([state.localFamily ? 'local' : state.privateFamily ? 'private' : 'account',
        state.user.uid,state.household.id]) : '';
  }
  async function restore() {
    const current = binding, generation = ++version;
    lockRememberedReader();
    if (!current) return;
    const saved = await localGet(current);
    if (!saved || version !== generation) return;
    try {
      if (saved.key?.extractable !== false || saved.key.algorithm.name !== 'AES-GCM') throw Error();
      const entry = await decryptDeviceData(saved);
      if (version !== generation) return;
      if (entry.binding !== current || typeof entry.key !== 'string' || !entry.key) throw Error();
      const choice = readerSelection(state,'personal-' + entry.provider,entry.key,entry.automatic,entry.model);
      activateReader({...choice,remembered:true});
    } catch {
      if (version === generation) throw Error('Could not unlock the saved API key. Open Import reader to enter it again.');
    }
  }
  function load() {
    const current = binding;
    pending = restore().then(() => { if (binding === current) changed(); }, error => {
      if (binding === current) changed(error);
    });
  }
  tabs.onmessage = ({data}) => { if (binding && binding === data) load(); };
  function erase(key) {
    return localDelete(key).then(() => tabs.postMessage(key));
  }
  return {
    select(allowed) {
      const next = allowed && globalThis.isSecureContext && globalThis.crypto?.subtle && globalThis.indexedDB ? storageKey() : '';
      state.canRememberReader = Boolean(next);
      if (next === binding) return;
      const previous = binding;
      binding = next;
      if (previous) void erase(previous).catch(changed);
      load();
    },
    clear() {
      const current = binding || storageKey();
      version++; binding = ''; pending = undefined;
      state.canRememberReader = false;
      if (current) void erase(current).catch(changed);
    },
    get ready() { return pending; },
    async save(choice, remember, active) {
      const current = binding, generation = ++version;
      const verify = () => {
        if (version !== generation || !active()) throw Error('The active reader or family changed. Reopen Import reader.');
      };
      if (remember) {
        if (!current || choice.mode !== 'personal') throw Error('Open this family on a device with secure browser storage.');
        const key = await newDeviceKey();
        const {provider,model,automatic} = choice;
        const sealed = await encryptDeviceData(key,{binding:current,key:choice.key,provider,model,automatic});
        await updateLocal(current, () => {
          verify();
          return {data:{key,...sealed}};
        });
      } else if (current) {
        await removeLocalIf(current, () => { verify(); return true; });
      }
      verify();
      activateReader({...choice,remembered:remember});
      if (current) tabs.postMessage(current);
    },
    async forget() {
      const current = binding;
      if (!current) return;
      ++version;
      lockRememberedReader();
      await erase(current);
    },
  };
}
