import { describe, expect, it } from 'vitest';
import { PlatformError, publishToPlatform, testPlatformConnection } from '../../deploy/hostinger/mysql/social-platforms.mjs';
import { credentialsKeyReady, decryptCredentials, encryptCredentials } from '../../deploy/hostinger/mysql/social-credentials.mjs';
import { publishingOn } from '../../deploy/hostinger/mysql/social-rules.mjs';

type Call = { url: string; method: string; headers: Headers; body: unknown };
type Reply = { status?: number; json?: unknown } | Error;
/** A stand-in for the platforms: replies are given in order and every request is kept for inspection. */
function platform(replies: Reply[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: new Headers(init.headers), body: init.body });
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
  };
  return { fetch, calls };
}
const mp4 = { name: 'reel.mp4', mime: 'video/mp4', bytes: Buffer.from('0000ftypisom-video') };
const jpg = { name: 'post.jpg', mime: 'image/jpeg', bytes: Buffer.from([255, 216, 255, 1, 2]) };
const meta = { accountId: '1234', accessToken: 'synthetic-token', clientId: '', clientSecret: '', refreshToken: '' };
async function failure(run: Promise<unknown>) {
  try { await run; } catch (error) { if (error instanceof PlatformError) return { category: error.category, posted: error.posted }; throw error; }
  throw new Error('Expected the platform call to fail');
}

describe('requests sent to the social platforms', () => {
  it('uploads a Facebook photo with its caption and returns the post link', async () => {
    const p = platform([{ json: { id: '77', post_id: '1234_88' } }]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: 'New villa', title: 'Villa' });
    expect(result).toEqual({ externalId: '1234_88', url: 'https://www.facebook.com/1234_88' });
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0]?.url).toBe('https://graph.facebook.com/v21.0/1234/photos');
    const body = p.calls[0]?.body;
    if (!(body instanceof FormData)) throw new Error('Expected a form upload');
    expect(body.get('caption')).toBe('New villa');
    expect(body.get('access_token')).toBe('synthetic-token');
    expect(body.get('source')).toBeInstanceOf(Blob);
  });

  it('uploads a Facebook video to the video host with the caption as its description', async () => {
    const p = platform([{ json: { id: '555' } }]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: mp4, caption: 'Walkthrough', title: 'Tour' });
    expect(result.url).toBe('https://www.facebook.com/1234/videos/555');
    expect(p.calls[0]?.url).toBe('https://graph-video.facebook.com/v21.0/1234/videos');
    const body = p.calls[0]?.body;
    if (!(body instanceof FormData)) throw new Error('Expected a form upload');
    expect(body.get('description')).toBe('Walkthrough');
  });

  it('publishes an Instagram reel only after Instagram has finished fetching the media', async () => {
    const p = platform([{ json: { id: 'c1' } }, { json: { status_code: 'IN_PROGRESS' } }, { json: { status_code: 'FINISHED' } }, { json: { id: 'm1' } }, { json: { permalink: 'https://www.instagram.com/reel/abc/' } }]);
    const result = await publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: mp4, caption: 'Reel', title: 'Reel', mediaUrl: 'https://crm.example.invalid/api/public/hostinger-social-media/t/media.mp4', pollMs: 1 });
    expect(result).toEqual({ externalId: 'm1', url: 'https://www.instagram.com/reel/abc/' });
    expect(p.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(['POST /v21.0/1234/media', 'GET /v21.0/c1', 'GET /v21.0/c1', 'POST /v21.0/1234/media_publish', 'GET /v21.0/m1']);
    const container = p.calls[0]?.body;
    if (!(container instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(Object.fromEntries(container)).toMatchObject({ media_type: 'REELS', video_url: 'https://crm.example.invalid/api/public/hostinger-social-media/t/media.mp4', caption: 'Reel' });
    const publish = p.calls[3]?.body;
    if (!(publish instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(publish.get('creation_id')).toBe('c1');
  });

  it('stops without publishing when Instagram cannot process the media', async () => {
    const p = platform([{ json: { id: 'c1' } }, { json: { status_code: 'ERROR' } }]);
    expect(await failure(publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '', mediaUrl: 'https://crm.example.invalid/m.jpg', pollMs: 1 }))).toEqual({ category: 'media', posted: 'no' });
    expect(p.calls).toHaveLength(2);
  });

  it('refreshes the YouTube sign-in, then uploads the video with its title and description', async () => {
    const p = platform([{ json: { access_token: 'fresh-token' } }, { json: { id: 'vid9' } }]);
    const google = { accountId: 'UC1', accessToken: 'old-token', clientId: 'client', clientSecret: 'secret', refreshToken: 'refresh' };
    const result = await publishToPlatform('youtube', { fetch: p.fetch, credentials: google, file: mp4, caption: 'Site tour', title: 'Villa walkthrough' });
    expect(result).toEqual({ externalId: 'vid9', url: 'https://www.youtube.com/watch?v=vid9' });
    expect(p.calls[0]?.url).toBe('https://oauth2.googleapis.com/token');
    expect(p.calls[1]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status');
    expect(p.calls[1]?.headers.get('authorization')).toBe('Bearer fresh-token');
    expect(p.calls[1]?.headers.get('content-type')).toMatch(/^multipart\/related; boundary=crm-/);
    const body = p.calls[1]?.body;
    if (!(body instanceof Blob)) throw new Error('Expected an upload body');
    const text = Buffer.from(await body.arrayBuffer()).toString('latin1');
    expect(text).toContain('"title":"Villa walkthrough"');
    expect(text).toContain('"description":"Site tour"');
    expect(text).toContain('0000ftypisom-video');
  });

  it('uses the saved YouTube access token when no refresh token was saved', async () => {
    const p = platform([{ json: { id: 'v1' } }]);
    await publishToPlatform('youtube', { fetch: p.fetch, credentials: { ...meta, accountId: 'UC1' }, file: mp4, caption: '', title: 'T' });
    expect(p.calls[0]?.headers.get('authorization')).toBe('Bearer synthetic-token');
  });

  it('posts an Instagram carousel: one container per file, then a parent that lists them, with tags as hashtags', async () => {
    const p = platform([{ json: { id: 'c1' } }, { json: { id: 'c2' } }, { json: { id: 'p1' } }, { json: { status_code: 'FINISHED' } }, { json: { id: 'm1' } }, { json: { permalink: 'https://www.instagram.com/p/car/' } }]);
    const result = await publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: jpg, caption: 'Living room', title: '', mediaUrl: 'https://crm.example.invalid/a/media.jpg', extras: [{ file: jpg, mediaUrl: 'https://crm.example.invalid/b/media.jpg' }], tags: ['interior design', 'villa'], pollMs: 1 });
    expect(result).toEqual({ externalId: 'm1', url: 'https://www.instagram.com/p/car/' });
    expect(p.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(['POST /v21.0/1234/media', 'POST /v21.0/1234/media', 'POST /v21.0/1234/media', 'GET /v21.0/p1', 'POST /v21.0/1234/media_publish', 'GET /v21.0/m1']);
    const fields = p.calls.slice(0, 3).map((c) => (c.body instanceof URLSearchParams ? Object.fromEntries(c.body) : {}));
    expect(fields[0]).toMatchObject({ is_carousel_item: 'true', image_url: 'https://crm.example.invalid/a/media.jpg' });
    expect(fields[1]).toMatchObject({ is_carousel_item: 'true', image_url: 'https://crm.example.invalid/b/media.jpg' });
    expect(fields[2]).toMatchObject({ media_type: 'CAROUSEL', children: 'c1,c2', caption: 'Living room\n\n#interiordesign #villa' });
  });

  it('posts several Facebook photos as one post', async () => {
    const p = platform([{ json: { id: '11' } }, { json: { id: '12' } }, { json: { id: '1234_99' } }]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: 'Before and after', title: '', extras: [{ file: jpg, mediaUrl: null }] });
    expect(result).toEqual({ externalId: '1234_99', url: 'https://www.facebook.com/1234_99' });
    const first = p.calls[0]?.body;
    if (!(first instanceof FormData)) throw new Error('Expected a form upload');
    expect(first.get('published')).toBe('false');
    expect(p.calls[2]?.url).toBe('https://graph.facebook.com/v21.0/1234/feed');
    const post = p.calls[2]?.body;
    if (!(post instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(post.get('message')).toBe('Before and after');
    expect(post.get('attached_media')).toBe('[{"media_fbid":"11"},{"media_fbid":"12"}]');
  });

  it('sends YouTube tags and a thumbnail, and still reports the video as posted when the thumbnail is refused', async () => {
    const youtube = { ...meta, accountId: 'UC1' };
    const ok = platform([{ json: { id: 'v2' } }, { json: { items: [] } }]);
    const posted = await publishToPlatform('youtube', { fetch: ok.fetch, credentials: youtube, file: mp4, caption: 'Tour', title: 'Villa', tags: ['interior design', 'villa'], thumbnail: { file: jpg, mediaUrl: null } });
    expect(posted).toEqual({ externalId: 'v2', url: 'https://www.youtube.com/watch?v=v2' });
    const upload = ok.calls[0]?.body;
    if (!(upload instanceof Blob)) throw new Error('Expected an upload body');
    expect(Buffer.from(await upload.arrayBuffer()).toString('latin1')).toContain('"tags":["interior design","villa"]');
    expect(ok.calls[1]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=v2&uploadType=media');
    expect(ok.calls[1]?.headers.get('content-type')).toBe('image/jpeg');
    const refused = platform([{ json: { id: 'v3' } }, { status: 403, json: { error: { errors: [{ reason: 'forbidden' }] } } }]);
    expect(await publishToPlatform('youtube', { fetch: refused.fetch, credentials: youtube, file: mp4, caption: '', title: 'T', thumbnail: { file: jpg, mediaUrl: null } })).toEqual({ externalId: 'v3', url: 'https://www.youtube.com/watch?v=v3', thumbnailFailed: true });
  });

  it('refuses a carousel or thumbnail the platform cannot take, without calling the platform', async () => {
    const p = platform([]);
    const extra = (file: typeof jpg) => [{ file, mediaUrl: 'https://x.invalid/b' }];
    expect(await failure(publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '', extras: extra(mp4) }))).toEqual({ category: 'media', posted: 'no' });
    expect(await failure(publishToPlatform('youtube', { fetch: p.fetch, credentials: meta, file: mp4, caption: '', title: '', extras: extra(mp4) }))).toEqual({ category: 'media', posted: 'no' });
    expect(await failure(publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '', thumbnail: { file: jpg, mediaUrl: null } }))).toEqual({ category: 'media', posted: 'no' });
    expect(p.calls).toHaveLength(0);
  });

  it('refuses a file type the platform cannot post, without calling the platform', async () => {
    const p = platform([]);
    const png = { name: 'a.png', mime: 'image/png', bytes: Buffer.from('x') };
    expect(await failure(publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: png, caption: '', title: '', mediaUrl: 'https://x.invalid/a' }))).toEqual({ category: 'media', posted: 'no' });
    expect(await failure(publishToPlatform('youtube', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '' }))).toEqual({ category: 'media', posted: 'no' });
    expect(p.calls).toHaveLength(0);
  });

  it('names a clear refusal, and treats a lost or broken reply to the publishing call as "may have been posted"', async () => {
    const send = (reply: Reply) => failure(publishToPlatform('facebook', { fetch: platform([reply]).fetch, credentials: meta, file: jpg, caption: '', title: '' }));
    expect(await send({ status: 400, json: { error: { code: 190 } } })).toEqual({ category: 'auth', posted: 'no' });
    expect(await send({ status: 400, json: { error: { code: 200 } } })).toEqual({ category: 'permission', posted: 'no' });
    expect(await send({ status: 429, json: {} })).toEqual({ category: 'rate-limit', posted: 'no' });
    expect(await send({ status: 500, json: {} })).toEqual({ category: 'refused', posted: 'unknown' });
    expect(await send(new Error('socket hang up'))).toEqual({ category: 'network', posted: 'unknown' });
    const beforePublishing = platform([new Error('socket hang up')]);
    expect(await failure(publishToPlatform('instagram', { fetch: beforePublishing.fetch, credentials: meta, file: jpg, caption: '', title: '', mediaUrl: 'https://x.invalid/a.jpg' }))).toEqual({ category: 'network', posted: 'no' });
  });

  it('checks a connection with a read-only request and returns the account name', async () => {
    const page = platform([{ json: { name: 'Interior Home Expert' } }]);
    expect(await testPlatformConnection('facebook', { fetch: page.fetch, credentials: meta })).toEqual({ name: 'Interior Home Expert' });
    expect(page.calls[0]?.method).toBe('GET');
    const channel = platform([{ json: { items: [{ id: 'UC-other', snippet: { title: 'Someone else' } }] } }]);
    expect(await failure(testPlatformConnection('youtube', { fetch: channel.fetch, credentials: { ...meta, accountId: 'UC1' } }))).toEqual({ category: 'permission', posted: 'no' });
  });
});

describe('private API settings and the posting switch', () => {
  const env = { SOCIAL_CREDENTIALS_KEY: 'ab'.repeat(32) };
  it('reads back exactly what was sealed, and nothing with another key or an altered text', () => {
    const sealed = encryptCredentials({ accessToken: 'synthetic-token' }, env);
    expect(sealed).not.toContain('synthetic');
    expect(decryptCredentials(sealed, env)).toEqual({ accessToken: 'synthetic-token' });
    expect(() => decryptCredentials(sealed, { SOCIAL_CREDENTIALS_KEY: 'cd'.repeat(32) })).toThrow('social-credentials-unreadable');
    expect(() => decryptCredentials(`${sealed}AAAA`, env)).toThrow('social-credentials-unreadable');
    expect(() => encryptCredentials({}, { SOCIAL_CREDENTIALS_KEY: 'short' })).toThrow('social-encryption-required');
    expect(credentialsKeyReady(env)).toBe(true);
    expect(credentialsKeyReady({})).toBe(false);
  });
  it('keeps automatic posting off unless the saved switch says on', () => {
    expect(publishingOn(undefined)).toBe(false);
    expect(publishingOn('{"enabled":false}')).toBe(false);
    expect(publishingOn('not json')).toBe(false);
    expect(publishingOn('{"enabled":true}')).toBe(true);
    expect(publishingOn({ enabled: true })).toBe(true);
  });
});

type RawReply = { status?: number; json?: unknown; headers?: Record<string, string> } | Error;
/** Like `platform`, with reply headers and statuses such as 308, for uploads sent in pieces. */
function pieces(replies: RawReply[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: new Headers(init.headers), body: init.body });
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    if (reply instanceof Error) throw reply;
    return new Response(reply.json === undefined ? '' : JSON.stringify(reply.json), { status: reply.status ?? 200, headers: reply.headers ?? {} });
  };
  return { fetch, calls };
}
const size = (body: unknown) => (body instanceof Blob ? body.size : -1);
const big = { name: 'tour.mp4', mime: 'video/mp4', bytes: Buffer.alloc(25, 7) };
const session = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=synthetic';

describe('large videos sent in pieces', () => {
  it('sends a large YouTube video piece by piece, continuing from where Google says it is', async () => {
    const p = pieces([
      { headers: { location: session } },
      { status: 308, headers: { range: 'bytes=0-9' } },
      // Google kept only part of the second piece: the next one starts right after what it holds.
      { status: 308, headers: { range: 'bytes=0-14' } },
      { status: 201, json: { id: 'big1' } },
    ]);
    const result = await publishToPlatform('youtube', { fetch: p.fetch, credentials: { ...meta, accountId: 'UC1' }, file: big, caption: 'Full tour', title: 'Villa tour', tags: ['villa'], largeBytes: 20, pieceBytes: 10 });
    expect(result).toEqual({ externalId: 'big1', url: 'https://www.youtube.com/watch?v=big1' });
    expect(p.calls[0]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status');
    expect(p.calls[0]?.headers.get('x-upload-content-length')).toBe('25');
    expect(JSON.parse(String(p.calls[0]?.body))).toMatchObject({ snippet: { title: 'Villa tour', description: 'Full tour', tags: ['villa'] }, status: { privacyStatus: 'public' } });
    expect(p.calls.slice(1).map((c) => `${c.method} ${c.url === session} ${c.headers.get('content-range')} ${size(c.body)}`)).toEqual([
      'PUT true bytes 0-9/25 10', 'PUT true bytes 10-19/25 10', 'PUT true bytes 15-24/25 10',
    ]);
  });

  it('keeps small YouTube videos on the single request', async () => {
    const p = pieces([{ json: { id: 'small1' } }]);
    await publishToPlatform('youtube', { fetch: p.fetch, credentials: { ...meta, accountId: 'UC1' }, file: big, caption: '', title: 'T' });
    expect(p.calls[0]?.url).toContain('uploadType=multipart');
  });

  it('never calls a YouTube post sent when a piece fails early, and asks for a check when the last piece is lost', async () => {
    const youtube = { ...meta, accountId: 'UC1' };
    const send = (replies: RawReply[]) => failure(publishToPlatform('youtube', { fetch: pieces(replies).fetch, credentials: youtube, file: big, caption: '', title: 'T', largeBytes: 20, pieceBytes: 10 }));
    expect(await send([{ status: 403, json: { error: { errors: [{ reason: 'quotaExceeded' }] } } }])).toEqual({ category: 'rate-limit', posted: 'no' });
    expect(await send([{ headers: { location: 'https://elsewhere.example.invalid/upload' } }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([{ headers: { location: session } }, new Error('socket closed')])).toEqual({ category: 'network', posted: 'no' });
    expect(await send([{ headers: { location: session } }, { status: 308, headers: { range: 'bytes=0-9' } }, { status: 308 }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([{ headers: { location: session } }, { status: 308, headers: { range: 'bytes=0-9' } }, { status: 308, headers: { range: 'bytes=0-19' } }, new Error('socket closed')])).toEqual({ category: 'network', posted: 'unknown' });
    expect(await send([{ headers: { location: session } }, { status: 308, headers: { range: 'bytes=0-9' } }, { status: 308, headers: { range: 'bytes=0-19' } }, { status: 503 }])).toEqual({ category: 'refused', posted: 'unknown' });
  });

  it('sends a large Facebook video in the pieces Facebook asks for, then finishes with the caption', async () => {
    const p = pieces([
      { json: { upload_session_id: 's1', video_id: 'v77', start_offset: '0', end_offset: '10' } },
      { json: { start_offset: '10', end_offset: '25' } },
      { json: { start_offset: '25', end_offset: '25' } },
      { json: { success: true } },
    ]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: big, caption: 'Full walkthrough', title: 'Tour', largeBytes: 20 });
    expect(result).toEqual({ externalId: 'v77', url: 'https://www.facebook.com/1234/videos/v77' });
    const fields = p.calls.map((c) => { if (!(c.body instanceof FormData)) throw new Error('Expected a form upload'); return c.body; });
    expect(p.calls.every((c) => c.url === 'https://graph-video.facebook.com/v21.0/1234/videos')).toBe(true);
    expect(fields.map((f) => f.get('upload_phase'))).toEqual(['start', 'transfer', 'transfer', 'finish']);
    expect(fields[0]?.get('file_size')).toBe('25');
    expect([fields[1], fields[2]].map((f) => [f?.get('start_offset'), size(f?.get('video_file_chunk'))])).toEqual([['0', 10], ['10', 15]]);
    expect(fields[3]?.get('description')).toBe('Full walkthrough');
    expect(fields[3]?.get('upload_session_id')).toBe('s1');
  });

  it('stops a large Facebook video that Facebook does not move forward, and asks for a check when the finish is lost', async () => {
    const send = (replies: RawReply[]) => failure(publishToPlatform('facebook', { fetch: pieces(replies).fetch, credentials: meta, file: big, caption: '', title: 'T', largeBytes: 20 }));
    const start: RawReply = { json: { upload_session_id: 's1', video_id: 'v1', start_offset: '0', end_offset: '10' } };
    expect(await send([{ status: 400, json: { error: { code: 190 } } }])).toEqual({ category: 'auth', posted: 'no' });
    expect(await send([start, { json: { start_offset: '0', end_offset: '10' } }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([start, { json: { start_offset: '10', end_offset: '10' } }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([start, { json: { start_offset: '25', end_offset: '25' } }, new Error('socket closed')])).toEqual({ category: 'network', posted: 'unknown' });
    expect(await send([start, { json: { start_offset: '25', end_offset: '25' } }, { status: 500 }])).toEqual({ category: 'refused', posted: 'unknown' });
  });
});

it('sends Instagram options including explicit false and a zero offset',async()=>{
 const p=platform([{json:{id:'c'}},{json:{status_code:'FINISHED'}},{json:{id:'p'}},{json:{}}]);
 await publishToPlatform('instagram',{fetch:p.fetch,credentials:meta,file:mp4,caption:'Villa',mediaUrl:'https://example.org/v.mp4',pollMs:1,meta:{collaborators:['designer'],offsetMs:0,audioName:'Walkthrough',shareToFeed:false}});
 expect(Object.fromEntries(p.calls[0]?.body as URLSearchParams)).toMatchObject({collaborators:'["designer"]',thumb_offset:'0',share_to_feed:'false',audio_name:'Walkthrough'});
});
it('attaches image descriptions to Instagram children and invitations to their parent',async()=>{
 const q=platform([{json:{id:'a'}},{json:{id:'b'}},{json:{id:'c'}},{json:{status_code:'FINISHED'}},{json:{id:'p'}},{json:{}}]);
 await publishToPlatform('instagram',{fetch:q.fetch,credentials:meta,file:jpg,format:'carousel',caption:'Villa',mediaUrl:'https://example.org/a.jpg',extras:[{file:jpg,mediaUrl:'https://example.org/b.jpg'}],pollMs:1,meta:{collaborators:['designer'],alt:['Room','Stairs']}});
 const fields=q.calls.slice(0,3).map(call=>call.body as URLSearchParams);
 expect(fields.map(body=>body.get('alt_text'))).toEqual(['Room','Stairs',null]);
 expect(fields.map(body=>body.get('collaborators'))).toEqual([null,null,'["designer"]']);
});
it('sends a Facebook link and photo description separately',async()=>{
 const q=platform([{json:{id:'post'}},{json:{id:'photo'}}]);
 await publishToPlatform('facebook',{fetch:q.fetch,credentials:meta,file:null,format:'text',caption:'Visit',meta:{link:'https://example.org/'}});
 await publishToPlatform('facebook',{fetch:q.fetch,credentials:meta,file:jpg,format:'image',caption:'Villa',meta:{alt:['Kitchen']}});
 expect((q.calls[0]?.body as URLSearchParams).get('link')).toBe('https://example.org/');
 expect((q.calls[1]?.body as FormData).get('alt_text_custom')).toBe('Kitchen');
});

import {capture,commentEvent,contact,matches,sendPrivate} from '../../deploy/hostinger/mysql/meta-engagement.mjs';
import {checkFacebook,measures} from '../../deploy/hostinger/mysql/meta-tools.mjs';
import {validExtras} from '../../deploy/hostinger/mysql/meta-fields.mjs';
it('sends the trial strategy, public tags and location in a reel container',async()=>{
 const p=platform([{json:{id:'c'}},{json:{status_code:'FINISHED'}},{json:{id:'p'}},{json:{}}])
 await publishToPlatform('instagram',{fetch:p.fetch,credentials:meta,file:mp4,caption:'Tour',mediaUrl:'https://example.org/x.mp4',pollMs:1,meta:{trial:'MANUAL',people:[{username:'studio'}],place:'456'}})
 const b=p.calls[0]?.body
 if(!(b instanceof URLSearchParams))throw Error()
 expect(b.get('location_id')).toBe('456')
 expect(b.get('trial_params')).toBe('{"graduation_strategy":"MANUAL"}')
 expect(b.get('user_tags')).toBe('[{"username":"studio"}]')
 expect(validExtras({trial:'MANUAL',shareToFeed:false},true,'reel')).toBe(false)
 expect(validExtras({products:['123']},true,'story')).toBe(false)
 expect(validExtras({people:[{username:'studio',x:0,y:0}]},true,'story')).toBe(true)
})
it('accepts explicit callback details only',()=>{
 expect(contact('Call me | Example | +91 98765 43210 | Delhi')).toEqual({phone:'9876543210',name:'Example',city:'Delhi'})
 expect(contact('My phone 9876543210')).toBeNull()
 expect(contact('CALL ME | Name | 123 | City')).toBeNull()
 expect(matches('price?', ['Price'])).toBe(true)
 expect(matches('overpriced', ['price'])).toBe(false)
 expect(matches('stop price', ['price'])).toBe(false)
 expect(matches('कीमत?', ['कीमत'])).toBe(true)
})
it('filters replies, edits and self-comments',()=>{
 const ev={field:'feed',value:{item:'comment',verb:'add',comment_id:'23_56',post_id:'12_34',message:'price',from:{id:'42'}}}
 expect(commentEvent('facebook',{id:'12'},ev)?.comment).toBe('23_56')
 expect(commentEvent('facebook',{id:'42'},ev)).toBeNull()
 expect(commentEvent('facebook',{id:'12'},{...ev,value:{...ev.value,verb:'edit'}})).toBeNull()
})
it('reserves private sends before a request so webhook retries do not duplicate them',async()=>{
 let reserved=false
 const db={execute:async(sql:string)=>{const first=!reserved;reserved=true;return [{affectedRows:first?1:0}]}}
 const p=platform([{json:{message_id:'42'}}])
 const send=()=>sendPrivate(db,p.fetch,'instagram','123','55','Hi','test')
 const results=await Promise.all([send(),send()])
 expect(results.filter(x=>x.ok)).toHaveLength(1)
 expect(p.calls).toHaveLength(1)
 expect(p.calls[0]?.body).toContain('"comment_id":"55"')
})
it('creates one lead with the previous owner when a DM callback repeats',async()=>{
 const sqls:string[]=[],inserts:unknown[][]=[]
 let claims=0
 const db={execute:async(sql:string,values:unknown[])=>{
 sqls.push(sql)
 if(sql.startsWith('INSERT IGNORE'))return [{affectedRows:claims++===0?1:0}]
 if(sql.includes('FROM leads ORDER'))return [[{phone:'9876543210',assigned_to:'existing'}]]
 if(sql.startsWith('INSERT INTO leads'))inserts.push(values)
 return [[]]
 }}
 const run=(accounts:string)=>capture(db,'instagram','12','56','CALL ME | Name | 9876543210 | City',{META_DM_LEAD_ACCOUNTS:accounts})
 await run('123')
 expect(sqls).toHaveLength(0)
 await run('12')
 await run('12')
 expect(inserts).toHaveLength(1)
 expect(inserts[0]?.[3]).toBe('existing')
 expect(sqls.some(s=>s.includes('notifications'))).toBe(true)
})
it('only checks publication of a native schedule and never posts again',async()=>{
 const p=platform([{json:{id:'123',is_published:false}},{json:{id:'123',is_published:true}}])
 await expect(checkFacebook(p.fetch,{external_id:'123'},'test')).rejects.toThrow()
 expect((await checkFacebook(p.fetch,{external_id:'123'},'test')).externalId).toBe('123')
 expect(p.calls.map(c=>c.method)).toEqual(['GET','GET'])
})
it('preserves zero skip rates and missing view counts',()=>{
 expect(measures([{name:'reels_skip_rate',values:[{value:0}]},{name:'ig_reels_avg_watch_time',values:[{value:1520}]}])).toEqual({views:null,skipPercent:0,avgSeconds:1.52})
})
import {facebook} from '../../deploy/hostinger/mysql/meta-tools.mjs'
it('restricts native scheduling to the Head and saves the Facebook id against the existing job',async()=>{
 const p=platform([{json:{id:'123_555'}}])
 const d={id:'task',platform:'facebook',action:'handoff',post:'',confirm:'CONFIRM',message:''}
 const job={id:'job',status:'pending',external_id:null,caption:'Tour',attempts:0,run_at:new Date(Date.now()+3600000),settings:JSON.stringify({account:'123',meta:{link:'https://example.org/'}})}
 const statements:string[]=[]
 const db={getConnection:async()=>({
 beginTransaction(){},commit(){},rollback(){},release(){},
 async execute(sql:string){
 statements.push(sql)
 if(sql.startsWith('SELECT * FROM hostinger_social_tasks'))return [[{id:'task',status:'scheduled'}]]
 if(sql.startsWith('SELECT j.*'))return [[job]]
 if(sql.startsWith('SELECT value'))return [[{value:'{"enabled":true}'}]]
 if(sql.startsWith('SELECT status'))return [[{status:'sending',external_id:null}]]
 return [[]]
 }
 })}
 const run=(head:boolean)=>facebook(db,{head,superAdmin:head},d,p.fetch,async()=>meta)
 await expect(run(false)).rejects.toThrow('permission-denied')
 expect(p.calls).toHaveLength(0)
 await expect(run(true)).resolves.toMatchObject({ok:true})
 const body=p.calls[0]?.body
 if(!(body instanceof URLSearchParams))throw Error()
 expect(body.get('published')).toBe('false')
 expect(body.get('scheduled_publish_time')).toBe(String(Math.floor(job.run_at.getTime()/1000)))
 expect(body.get('link')).toBe('https://example.org/')
 expect(statements.some(s=>s.includes("SET status='pending',external_id=?"))).toBe(true)
})
import {inbox} from '../../deploy/hostinger/mysql/studio-inbox.mjs'
it('applies team scope to inbox counts and pagination including the overdue filter',async()=>{
 const calls:{sql:string;values:string[]}[]=[]
 const pool={execute:async(sql:string,values:string[])=>{
 calls.push({sql,values})
 return sql.includes('COUNT(')?[[{total:31}]]:[Array.from({length:31},(_,id)=>({id}))]
 }}
 const out=await inbox(pool,{head:false,id:'manager',reports:new Set(['employee'])},{op:'threads',network:'facebook',filter:'late',page:2,ending:'87'})
 expect(out.items).toHaveLength(30)
 expect(out.more).toBe(true)
 for(const c of calls){
 expect(c.sql).toContain('owner_id IN (?,?)')
 expect(c.values).toEqual(['manager','employee','facebook','%87'])
 }
 expect(calls[1]?.sql).toContain('INTERVAL 30 MINUTE')
 expect(calls[1]?.sql).toContain('LIMIT 31 OFFSET 60')
})
it('reminds the current active owner once on a repeat DM without changing the lead', async () => {
  const notices: unknown[][] = []
  let claimed = false
  const db = {execute: async (sql:string, params:unknown[]) => {
    if (sql.includes('callback-repeat')) {
      const affectedRows = claimed ? 0 : 1
      claimed = true
      return [{affectedRows}]
    }
    if (sql.startsWith('INSERT IGNORE')) return [{affectedRows:0}]
    if (sql.includes('JOIN leads l')) return [[{id:'one',lead_code:'IHE-test',assigned_to:'owner'}]]
    if (sql.includes('INSERT INTO notifications')) { notices.push(params); return [{}] }
    throw Error(sql)
  }}
  for (let i=0;i<2;i++) await capture(db,'facebook','12','56','CALL ME | Name | 9876543210 | City',{META_DM_LEAD_ACCOUNTS:'12'})
  expect(notices).toEqual([['owner','Repeat callback requested','facebook · IHE-test']])
})
