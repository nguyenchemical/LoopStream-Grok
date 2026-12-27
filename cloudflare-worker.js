/**
 * LoopStream Proxy Worker – tối ưu Cloudflare Free Plan
 * 
 * Cách dùng:
 * 1. Vào https://dash.cloudflare.com → Workers & Pages
 * 2. Chọn Worker (hoặc Create Worker)
 * 3. Edit code → XÓA HẾT code cũ → dán TOÀN BỘ nội dung file này
 * 4. Bấm Deploy / Save and Deploy
 * 
 * URL Worker sau khi deploy (ví dụ):
 * https://grok-loopstream.note39657.workers.dev
 * 
 * App sẽ gọi dạng:
 * https://your-worker.workers.dev/?url=https://example.com/video.mp4&t=...&r=...
 * 
 * Giới hạn Free: ~100.000 requests/ngày
 */

export default {
  async fetch(request) {
    // Xử lý CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': 'Range, Content-Type, Accept, Origin',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const url = new URL(request.url);
    const target = url.searchParams.get('url');

    if (!target) {
      return new Response(JSON.stringify({
        error: 'Missing ?url=',
        usage: 'https://your-worker.workers.dev/?url=https://example.com/video.mp4',
        note: 'LoopStream Proxy Worker'
      }, null, 2), {
        status: 400,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    // Chỉ cho phép http/https
    if (!/^https?:\/\//i.test(target)) {
      return new Response('Only http/https URLs allowed', {
        status: 403,
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    // Chặn các target nguy hiểm / nội bộ
    const blocked = [
      'localhost', '127.0.0.1', '0.0.0.0',
      'metadata.google', '169.254.',
      '[::1]', '::1'
    ];
    if (blocked.some(b => target.toLowerCase().includes(b))) {
      return new Response('Blocked target', {
        status: 403,
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    try {
      const incomingRange = request.headers.get('Range') || '';
      const fetchHeaders = {
        'User-Agent': request.headers.get('User-Agent') || 'Mozilla/5.0 (compatible; LoopStream/1.1)',
        'Accept': '*/*',
        'Accept-Encoding': 'identity', // quan trọng cho video stream
      };
      if (incomingRange) {
        fetchHeaders['Range'] = incomingRange;
      }

      const resp = await fetch(target, {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: fetchHeaders,
        redirect: 'follow',
        cf: {
          cacheTtl: 0,           // không cache body video
          cacheEverything: false
        },
      });

      // Chỉ forward các header cần thiết cho video player
      const outHeaders = new Headers();
      const passHeaders = [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
        'etag',
        'last-modified'
      ];
      for (const h of passHeaders) {
        const v = resp.headers.get(h);
        if (v) outHeaders.set(h, v);
      }

      // CORS + chống cache
      outHeaders.set('Access-Control-Allow-Origin', '*');
      outHeaders.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, ETag');
      outHeaders.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      outHeaders.set('Pragma', 'no-cache');
      outHeaders.set('X-Proxied-By', 'LoopStream-Worker');
      outHeaders.set('X-Edge-Time', new Date().toISOString());

      return new Response(resp.body, {
        status: resp.status,
        statusText: resp.statusText,
        headers: outHeaders,
      });
    } catch (e) {
      return new Response(JSON.stringify({
        error: 'Proxy failed',
        message: e.message || String(e)
      }, null, 2), {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }
  },
};
