import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), 'VITE_');
    const publicSiteUrl = new URL((env.VITE_PUBLIC_SITE_URL || 'https://knowledgehub.roycheruiyot-10.workers.dev').replace(/\/+$/, '') + '/');
    if (!['https:', 'http:'].includes(publicSiteUrl.protocol) || publicSiteUrl.search || publicSiteUrl.hash) {
        throw new Error('VITE_PUBLIC_SITE_URL must be an HTTP(S) URL without a query or fragment.');
    }
    return {
        base: publicSiteUrl.pathname,
        plugins: [react(), {
                name: 'public-site-url',
                transformIndexHtml(html) {
                    return html.replaceAll('__PUBLIC_SITE_URL__', publicSiteUrl.href.replaceAll('&', '&amp;'));
                },
            }],
    };
});
