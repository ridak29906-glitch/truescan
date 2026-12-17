import {defineConfig} from 'vite';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';

const templateRoutes = {
  name: 'mavelo-template-routes',
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      const [pathname, query] = (request.url || '').split(/\?(.*)/s, 2);
      if (/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\/?$/.test(pathname)) {
        const route = pathname.replace(/\/$/, '') + '/index.html';
        if (existsSync(resolve(import.meta.dirname, 'public', '.' + route))) {
          request.url = query === undefined ? route : route + '?' + query;
        }
      }
      next();
    });
  },
};

export default defineConfig({
  plugins:[templateRoutes],
  server:{proxy:{'/api':{target:'http://127.0.0.1:5100',changeOrigin:true,timeout:180000,proxyTimeout:180000}}},
  build:{rolldownOptions:{input:{
    home:resolve(import.meta.dirname,'index.html'),
    studio:resolve(import.meta.dirname,'studio.html')
  }}}
});
