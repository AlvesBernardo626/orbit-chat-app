import { pickProfileImage } from '../platform/files';
import { notify } from './Notice';

/** kind: 'avatar' | 'banner'. Null when there is nothing to use; the reason
 * has already been said. */
export async function choosePhoto(kind) {
  try {
    return await pickProfileImage(kind);
  } catch (err) {
    notify(err.message === 'too_large' ? 'Imagem animada muito grande (máx. 7 MB)' : 'Não foi possível usar essa imagem');
    return null;
  }
}
