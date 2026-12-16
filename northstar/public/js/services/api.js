import { marketApiOrigin } from './api-config.js';

export function marketApiUrl(endpoint) {
  if(!marketApiOrigin && location.hostname.endsWith('.github.io')) {
    throw new Error('這個 GitHub Pages 網站尚未連接行情後端。');
  }
  return new URL('api/'+endpoint,marketApiOrigin || new URL('./',document.baseURI));
}
