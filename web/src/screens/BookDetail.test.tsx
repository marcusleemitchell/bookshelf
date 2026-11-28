import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { noteCreateSchema } from '../../../shared/index.ts';
import { deriveBookTheme } from '../lib/coverTheme.ts';
import { IDS, hailMary, leGuin, makeFormat, makeNote, makeSession } from '../test/fixtures.ts';
import { defaultRoutes, renderApp } from '../test/render.tsx';
import { createMockServer, ok, type MockRequest, type RouteTable } from '../test/server.ts';

function bookRoutes(extra: RouteTable = {}): RouteTable {
  return {
    'GET /api/books/:id': ok(leGuin()),
    'GET /api/sessions': ok([
      makeSession(),
      makeSession({
        id: IDS.session2,
        startedAt: '2026-11-10T20:00:00.000Z',
        endedAt: '2026-11-10T20:30:00.000Z',
        startValue: 60,
        endValue: 90,
        startPercent: 19.74,
        endPercent: 29.61,
        note: null,
      }),
    ]),
    'GET /api/books/:id/notes': ok([makeNote()]),
    'PATCH /api/books/:id': (req: MockRequest) => ({ body: leGuin(req.body as object) }),
    ...extra,
  };
}

const hash = `#/books/${IDS.leGuin}`;

describe('Book detail', () => {
  it('shows the book, progress, chart summary, sessions, notes, tags, reads and metadata', async () => {
    renderApp({ hash, routes: bookRoutes() });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/finish by 29\/11\/2026 \(15 days\)/)).toBeInTheDocument();
    expect(
      await screen.findByText(
        /From 29.6% on 10\/11\/2026 to 40.1% on 13\/11\/2026, over 2 sessions/,
      ),
    ).toBeInTheDocument();
    const sessions = screen.getByRole('heading', { name: 'Sessions' }).parentElement;
    expect(sessions && within(sessions).getByText('13/11/2026')).toBeInTheDocument();
    expect(sessions && within(sessions).getByText('p. 90 → p. 122 (40.1%)')).toBeInTheDocument();
    expect(await screen.findByText('“Light is the left hand of darkness.”')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Science fiction' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('First read')).toBeInTheDocument();
    expect(screen.getByText('9780441478125')).toBeInTheDocument();
    expect(screen.getByText('Open Library')).toBeInTheDocument();
  });

  it('shows the publication date as DD/MM/YYYY and the language by name', async () => {
    renderApp({
      hash,
      routes: bookRoutes({
        'GET /api/books/:id': ok(leGuin({ publishedDate: '2019-09-03', language: 'eng' })),
      }),
    });
    const about = (await screen.findByRole('heading', { name: 'About' })).closest('section');
    expect(about && within(about).getByText('03/09/2019')).toBeInTheDocument();
    expect(about && within(about).getByText('English')).toBeInTheDocument();
  });

  it('changes status and rating through the API', async () => {
    const { user, server } = renderApp({ hash, routes: bookRoutes() });
    await user.selectOptions(await screen.findByLabelText('Shelf'), 'finished');
    await waitFor(() => {
      expect(server.callsTo('PATCH', `/api/books/${IDS.leGuin}`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Rating')).toBeEnabled();
    });
    await user.selectOptions(screen.getByLabelText('Rating'), '4');
    await waitFor(() => {
      expect(server.callsTo('PATCH', `/api/books/${IDS.leGuin}`).map((c) => c.body)).toEqual([
        { status: 'finished' },
        { rating: 4 },
      ]);
    });
  });

  it('queues a rating offline and shows it straight away', async () => {
    const { user, server, services } = renderApp({ hash, routes: bookRoutes() });
    await screen.findByLabelText('Rating');
    await screen.findByText('“Light is the left hand of darkness.”');
    server.offline = true;
    await user.selectOptions(screen.getByLabelText('Rating'), '3.5');
    expect(await screen.findByLabelText('Rated 3½ stars')).toBeInTheDocument();
    const ops = await services.outbox.list();
    expect(ops.map((o) => o.entity)).toEqual(['book']);
    expect(ops[0]?.payload).toMatchObject({ id: IDS.leGuin, rating: 3.5, status: 'reading' });
  });

  it('adds, edits and deletes notes, offline too', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, server, services } = renderApp({
      hash,
      routes: bookRoutes({
        'POST /api/books/:id/notes': (req) => ({
          status: 201,
          body: makeNote({ ...noteCreateSchema.parse(req.body), id: IDS.session2 }),
        }),
        'PATCH /api/books/:id/notes/:noteId': (req) => ({ body: makeNote(req.body as object) }),
        'DELETE /api/books/:id/notes/:noteId': () => ({ status: 204 }),
      }),
    });
    await user.click(await screen.findByText('Add a note or quote'));
    await user.type(
      screen.getByLabelText('Note', { selector: '#note-new-text' }),
      'Shifgrethor matters.',
    );
    await user.type(
      screen.getByLabelText('Location', { selector: '#note-new-location' }),
      'p. 120',
    );
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(server.callsTo('POST', `/api/books/${IDS.leGuin}/notes`)[0]?.body).toEqual({
        id: '00000000-0000-4000-8000-0000000003e8',
        kind: 'note',
        text: 'Shifgrethor matters.',
        location: 'p. 120',
      });
    });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const text = screen.getByLabelText('Quote', { selector: `#note-${IDS.note}-text` });
    await user.clear(text);
    await user.type(
      text,
      'Light is the left hand of darkness, and darkness the right hand of light.',
    );
    await user.click(
      within(text.closest('form') ?? document.body).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() => {
      expect(server.callsTo('PATCH', `/api/books/${IDS.leGuin}/notes/${IDS.note}`)).toHaveLength(1);
    });

    server.offline = true;
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(async () => {
      expect((await services.outbox.list()).map((o) => [o.entity, o.action])).toEqual([
        ['note', 'delete'],
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByText(/Light is the left hand/)).not.toBeInTheDocument();
    });
  });

  it('toggles tags, edits formats and deletes sessions online', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, server } = renderApp({
      hash,
      routes: bookRoutes({
        'PUT /api/books/:id/tags': (req) => ({ body: leGuin(req.body as object) }),
        'PATCH /api/books/:id/formats/:formatId': (req) => ({
          body: makeFormat({ id: IDS.leGuinPhysical, bookId: IDS.leGuin, ...(req.body as object) }),
        }),
        'POST /api/books/:id/formats': (req) => ({
          status: 201,
          body: makeFormat({ bookId: IDS.leGuin, ...(req.body as object) }),
        }),
        'DELETE /api/sessions/:id': () => ({ status: 204 }),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Book club' }));
    await waitFor(() => {
      expect(server.callsTo('PUT', `/api/books/${IDS.leGuin}/tags`)[0]?.body).toEqual({
        tagIds: [IDS.tagSciFi, IDS.tagBookClub],
      });
    });

    const length = screen.getByLabelText('Physical page count');
    await user.clear(length);
    await user.type(length, 'many');
    await user.click(
      within(length.closest('form') ?? document.body).getByRole('button', { name: 'Save' }),
    );
    expect(
      await screen.findByText('The page count must be a whole number above zero.'),
    ).toBeInTheDocument();
    await user.clear(length);
    await user.type(length, '320');
    await user.click(
      within(length.closest('form') ?? document.body).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() => {
      expect(
        server.callsTo('PATCH', `/api/books/${IDS.leGuin}/formats/${IDS.leGuinPhysical}`)[0]?.body,
      ).toEqual({
        pageCount: 320,
        audioDurationSeconds: null,
      });
    });

    await user.selectOptions(screen.getByLabelText('Format'), 'audiobook');
    await user.type(screen.getByLabelText('Length (h:mm:ss)'), '9:47:00');
    await user.click(screen.getByRole('button', { name: 'Add format' }));
    await waitFor(() => {
      expect(server.callsTo('POST', `/api/books/${IDS.leGuin}/formats`)[0]?.body).toMatchObject({
        format: 'audiobook',
        audioDurationSeconds: 35_220,
        pageCount: null,
      });
    });

    await user.click(screen.getByRole('button', { name: 'Delete session on 13/11/2026' }));
    await waitFor(() => {
      expect(server.callsTo('DELETE', `/api/sessions/${IDS.session1}`)).toHaveLength(1);
    });
  });

  it('labels imported sessions “Time unknown · imported” and adds a duration later', async () => {
    const imported = makeSession({
      id: IDS.session2,
      startedAt: '2026-11-07T12:00:00.000Z',
      endedAt: '2026-11-07T12:00:00.000Z',
      durationSeconds: null,
      source: 'bookpine',
      startValue: null,
      endValue: null,
      startPercent: null,
      endPercent: null,
      note: null,
    });
    const server = createMockServer({
      ...defaultRoutes(),
      ...bookRoutes({
        'GET /api/sessions': ok([imported]),
        'PATCH /api/sessions/:id': (req) => ({
          body: { ...imported, ...(req.body as object) },
        }),
      }),
    });
    const { user } = renderApp({ hash, server });
    const sessions = (await screen.findByRole('heading', { name: 'Sessions' })).parentElement;
    if (!sessions) throw new Error('no sessions section');
    expect(await within(sessions).findByText(/Time unknown · imported/)).toBeInTheDocument();
    expect(within(sessions).queryByText(/12:00/)).not.toBeInTheDocument();

    await user.click(
      within(sessions).getByRole('button', { name: 'Add reading time for 07/11/2026' }),
    );
    const minutes = within(sessions).getByLabelText('Minutes read on 07/11/2026');
    await user.type(minutes, '0');
    await user.click(within(sessions).getByRole('button', { name: 'Save' }));
    expect(within(sessions).getByRole('alert')).toHaveTextContent(
      'Enter whole minutes from 1 to 10080',
    );
    await user.clear(minutes);
    await user.type(minutes, '35');
    await user.click(within(sessions).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(server.callsTo('PATCH', `/api/sessions/${IDS.session2}`)[0]?.body).toEqual({
        durationSeconds: 2100,
      });
    });
    await waitFor(() => {
      expect(within(sessions).queryByLabelText(/Minutes read on/)).not.toBeInTheDocument();
    });
  });

  it('says how a closed read without recorded progress ended, and hides empty progress', async () => {
    const day = makeSession({
      id: IDS.session2,
      bookId: IDS.hailMary,
      readId: IDS.hailMaryRead,
      formatId: IDS.hailMaryAudio,
      progressUnit: 'percent',
      durationSeconds: null,
      source: 'bookpine',
      startValue: null,
      endValue: null,
      startPercent: null,
      endPercent: null,
      note: null,
    });
    const { unmount } = renderApp({
      hash: `#/books/${IDS.hailMary}`,
      routes: bookRoutes({
        'GET /api/books/:id': ok(hailMary({ progressPercent: null })),
        'GET /api/sessions': ok([day]),
      }),
    });
    expect(await screen.findByText('Finished on 02/10/2026')).toBeInTheDocument();
    const sessions = (await screen.findByRole('heading', { name: 'Sessions' })).parentElement;
    if (!sessions) throw new Error('no sessions section');
    expect(await within(sessions).findByText(/Time unknown · imported/)).toBeInTheDocument();
    expect(within(sessions).queryByText(/→/)).not.toBeInTheDocument();
    unmount();

    const stopped = hailMary({ progressPercent: null, status: 'dnf' });
    const dnfRead = {
      ...(stopped.currentRead as NonNullable<typeof stopped.currentRead>),
      outcome: 'dnf' as const,
    };
    renderApp({
      hash: `#/books/${IDS.hailMary}`,
      routes: bookRoutes({
        'GET /api/books/:id': ok({ ...stopped, currentRead: dnfRead, reads: [dnfRead] }),
        'GET /api/sessions': ok([]),
      }),
    });
    expect(await screen.findByText('Stopped on 02/10/2026')).toBeInTheDocument();
  });

  it('lets the add-time form be cancelled', async () => {
    const untimed = makeSession({ durationSeconds: null });
    const { user } = renderApp({
      hash,
      routes: bookRoutes({ 'GET /api/sessions': ok([untimed]) }),
    });
    const sessions = (await screen.findByRole('heading', { name: 'Sessions' })).parentElement;
    if (!sessions) throw new Error('no sessions section');
    // A session logged in the app without a time keeps its clock time.
    expect(await within(sessions).findByText(/20:00 · Time unknown/)).toBeInTheDocument();
    await user.click(within(sessions).getByRole('button', { name: /Add reading time/ }));
    await user.click(within(sessions).getByRole('button', { name: 'Cancel' }));
    expect(within(sessions).getByRole('button', { name: /Add reading time/ })).toBeInTheDocument();
  });

  it('starts a reread of a finished book', async () => {
    const { user, server } = renderApp({
      hash: `#/books/${IDS.hailMary}`,
      routes: bookRoutes({
        'GET /api/books/:id': ok(hailMary()),
        'GET /api/sessions': ok([]),
        'GET /api/books/:id/notes': ok([]),
        'POST /api/books/:id/reads': (req) => ({
          status: 201,
          body: {
            ...hailMary().reads[0],
            ...(req.body as object),
            number: 2,
            outcome: 'in_progress',
            finishedAt: null,
          },
        }),
      }),
    });
    expect(await screen.findByLabelText('Rated 4½ stars')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start a reread' }));
    await waitFor(() => {
      expect(server.callsTo('POST', `/api/books/${IDS.hailMary}/reads`)).toHaveLength(1);
    });
    expect(screen.getByText('No sessions yet.')).toBeInTheDocument();
  });

  it('starts the timer from the book and goes to Today', async () => {
    const { user, server } = renderApp({
      hash,
      routes: bookRoutes({
        'PUT /api/timer': (req) => ({
          body: {
            timer: null,
            elapsedSeconds: 0,
            serverTime: '2026-11-14T10:00:00.000Z',
            echo: req.body,
          },
        }),
      }),
    });
    await user.click(await screen.findByRole('button', { name: 'Start timer' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(server.callsTo('PUT', '/api/timer')[0]?.body).toMatchObject({
      action: 'start',
      bookId: IDS.leGuin,
    });
  });

  it('deletes the book after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, server } = renderApp({
      hash,
      routes: bookRoutes({ 'DELETE /api/books/:id': () => ({ status: 204 }) }),
    });
    await user.click(await screen.findByRole('button', { name: 'Delete book' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/library');
    });
    expect(server.callsTo('DELETE', `/api/books/${IDS.leGuin}`)).toHaveLength(1);
  });

  it('explains online-only edits made offline', async () => {
    const { user, server } = renderApp({ hash, routes: bookRoutes() });
    await screen.findByRole('button', { name: 'Book club' });
    server.offline = true;
    await user.click(screen.getByRole('button', { name: 'Book club' }));
    expect(await screen.findByText(/needs a connection to the server/)).toBeInTheDocument();
  });

  it('says when a book is not available offline', async () => {
    const server = createMockServer(defaultRoutes());
    server.offline = true;
    renderApp({ hash: '#/books/00000000-0000-4000-8000-000000009999', server });
    expect(await screen.findByText(/hasn’t been saved on this device/)).toBeInTheDocument();
  });
});

describe('Book detail layouts (ADR 0013)', () => {
  const root = document.documentElement;
  /** A teal cover with a coral motif. */
  const coverPixels = () => {
    const out: number[] = [];
    for (let i = 0; i < 900; i += 1) out.push(0x1f, 0x4e, 0x5a, 255);
    for (let i = 0; i < 100; i += 1) out.push(0xe8, 0x73, 0x5a, 255);
    return out;
  };
  const layoutRoute = (bookLayout: string): RouteTable => ({
    'GET /api/me/preferences': ok({ bookLayout }),
  });

  it('uses the band layout by default and tints the screen with the cover’s colours', async () => {
    const sampleImage = vi.fn(() => Promise.resolve(coverPixels()));
    const { container, user } = renderApp({ hash, routes: bookRoutes(), sampleImage });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' }),
    ).toBeInTheDocument();
    expect(container.querySelector('.book-page-band .band-hero')).not.toBeNull();
    expect(screen.getByText('Ursula K. Le Guin')).toHaveClass('band-authors');
    await waitFor(() => {
      expect(root.style.getPropertyValue('--book-light-band')).toBe('#1f4e5a');
    });
    expect(root).toHaveAttribute('data-book-theme');
    expect(root.style.getPropertyValue('--book-dark-bg')).toMatch(/^#[0-9a-f]{6}$/);
    expect(sampleImage).toHaveBeenCalledWith(leGuin().coverSrc);

    // Leaving the book restores the app's colours; coming back reuses the sample.
    await user.click(screen.getByRole('link', { name: 'Back' }));
    await waitFor(() => {
      expect(root).not.toHaveAttribute('data-book-theme');
    });
    expect(root.style.getPropertyValue('--book-light-band')).toBe('');
    window.location.hash = hash;
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    await waitFor(() => {
      expect(root.style.getPropertyValue('--book-light-band')).toBe('#1f4e5a');
    });
    expect(sampleImage).toHaveBeenCalledTimes(1);
  });

  it('shows the ambient layout with the blurred cover behind the page', async () => {
    const { container } = renderApp({
      hash,
      routes: bookRoutes(layoutRoute('ambient')),
      sampleImage: () => Promise.resolve(coverPixels()),
    });
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    expect(container.querySelector('.ambient-hero')).not.toBeNull();
    expect(container.querySelector('.book-ambient img')).toHaveAttribute('src', leGuin().coverSrc);
    const chips = screen.getByRole('list', { name: 'Shelf, rating and formats' });
    expect(within(chips).getByText('Reading')).toBeInTheDocument();
    expect(within(chips).getByText('Physical')).toBeInTheDocument();
    await waitFor(() => {
      expect(root).toHaveAttribute('data-book-theme');
    });
  });

  it('shows the halo layout with the progress figure, and without it when unknown', async () => {
    const first = renderApp({ hash, routes: bookRoutes(layoutRoute('halo')) });
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    expect(first.container.querySelector('.halo-percent')).toHaveTextContent('40%');
    first.unmount();

    const second = renderApp({
      hash,
      routes: bookRoutes({
        ...layoutRoute('halo'),
        'GET /api/books/:id': ok(leGuin({ progressPercent: null, rating: 4.5, formats: [] })),
      }),
    });
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    expect(second.container.querySelector('.halo-percent')).toBeNull();
    const chips = screen.getByRole('list', { name: 'Shelf, rating and formats' });
    expect(within(chips).getAllByRole('listitem')).toHaveLength(2);
    expect(within(chips).getByLabelText('Rated 4½ stars')).toBeInTheDocument();
  });

  it('keeps the classic page in the app’s own colours', async () => {
    const sampleImage = vi.fn(() => Promise.resolve(coverPixels()));
    const { container } = renderApp({
      hash,
      routes: bookRoutes(layoutRoute('classic')),
      sampleImage,
    });
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    await screen.findByText('“Light is the left hand of darkness.”');
    expect(container.querySelector('.book-hero')).not.toBeNull();
    expect(root).not.toHaveAttribute('data-book-theme');
    expect(sampleImage).not.toHaveBeenCalled();
  });

  it('falls back to the app’s green without a cover or when the cover can’t be read', async () => {
    const fallback = deriveBookTheme(null).light.accent;
    const first = renderApp({
      hash,
      routes: bookRoutes({ 'GET /api/books/:id': ok(leGuin({ coverSrc: null })) }),
    });
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    await waitFor(() => {
      expect(root.style.getPropertyValue('--book-light-accent')).toBe(fallback);
    });
    first.unmount();

    renderApp({
      hash,
      routes: bookRoutes(),
      sampleImage: () => Promise.reject(new Error('decode failed')),
    });
    await screen.findByRole('heading', { level: 2, name: 'The Left Hand of Darkness' });
    await waitFor(() => {
      expect(root.style.getPropertyValue('--book-light-accent')).toBe(fallback);
    });
  });
});
