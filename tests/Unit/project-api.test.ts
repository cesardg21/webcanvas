import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { getProject, saveProject, uploadProjectImage } from '../../resources/js/lib/project-api.ts';

const snapshot = {
    name: 'Research',
    display_settings: { showDots: false, showLabels: true, showConnections: false },
    screens: [],
    items: [],
    viewport: { x: 100, y: 140, zoom: 0.6 },
};

function mockSession(context: TestContext, basePath = '') {
    Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
            querySelector: (selector: string) => {
                if (selector === 'meta[name="csrf-token"]') return { content: 'test-csrf-token' };
                if (selector === 'meta[name="app-base-path"]') return { content: basePath };
                return null;
            },
        },
    });
    context.after(() => Reflect.deleteProperty(globalThis, 'document'));
}

test('saving sends the complete snapshot and revision with session protection', async (context) => {
    mockSession(context);
    context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
        assert.equal(url, '/projects/7');
        assert.equal(options.method, 'PATCH');
        assert.equal(
            (options.headers as Record<string, string>)['X-CSRF-TOKEN'],
            'test-csrf-token',
        );
        assert.deepEqual(JSON.parse(options.body as string), { ...snapshot, revision: 3 });
        return Response.json({ saved: true, revision: 4 });
    });
    assert.deepEqual(await saveProject(7, snapshot, 3), { saved: true, revision: 4 });
});

test('a stale save returns a conflict instead of reporting success', async (context) => {
    mockSession(context);
    context.mock.method(globalThis, 'fetch', async () => new Response('', { status: 409 }));
    assert.deepEqual(await saveProject(7, snapshot, 3), { saved: false, conflict: true });
});

test('failed saves reject and remote reads bypass the browser cache', async (context) => {
    mockSession(context);
    context.mock.method(globalThis, 'fetch', async () => new Response('', { status: 500 }));
    await assert.rejects(saveProject(7, snapshot, 3), /Save failed/);
    context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
        assert.equal(url, '/projects/7/state');
        assert.equal(options.cache, 'no-store');
        return Response.json({ project: { ...snapshot, id: 7, revision: 4 } });
    });
    assert.equal((await getProject(7)).revision, 4);
});

test('image uploads send the file and surface server validation errors', async (context) => {
    mockSession(context);
    const file = new File(['image'], 'image.png', { type: 'image/png' });
    context.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
        assert.equal(url, '/projects/7/images');
        assert.equal(options.method, 'POST');
        assert.equal((options.body as FormData).get('image'), file);
        return Response.json(
            { errors: { image: ['Image dimensions are too large.'] } },
            { status: 422 },
        );
    });
    await assert.rejects(uploadProjectImage(7, file), /Image dimensions are too large/);
});

test('project requests use the path WebCanvas is mounted under', async (context) => {
    mockSession(context, '/webcanvas');
    const urls: string[] = [];
    context.mock.method(globalThis, 'fetch', async (url: string) => {
        urls.push(url);
        return Response.json({ revision: 4, project: { ...snapshot, id: 7, revision: 4 } });
    });
    await saveProject(7, snapshot, 3);
    await getProject(7);
    await uploadProjectImage(7, new File(['image'], 'image.png', { type: 'image/png' }));
    assert.deepEqual(urls, [
        '/webcanvas/projects/7',
        '/webcanvas/projects/7/state',
        '/webcanvas/projects/7/images',
    ]);
});
