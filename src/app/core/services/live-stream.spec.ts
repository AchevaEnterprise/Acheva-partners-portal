import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LiveData } from '../live-data';
import { AuthService } from './auth.service';
import { LiveStream } from './live-stream';

describe('live stream', () => {
  let stream: LiveStream;
  let auth: { token: string; refreshAccount: jasmine.Spy };
  let heard: jasmine.Spy;
  let fetched: jasmine.Spy;

  /** A line that says each of these, then stays open. */
  const line = (...frames: string[]) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start: (controller) => {
          for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
        },
      }),
    );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(() => {
    auth = { token: 'token', refreshAccount: jasmine.createSpy('refreshAccount') };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: AuthService, useValue: auth }],
    });
    heard = spyOn(TestBed.inject(LiveData), 'heard');
    fetched = spyOn(window, 'fetch');
    stream = TestBed.inject(LiveStream);
  });

  afterEach(() => stream.stop());

  it('hears of a change, even one that arrives in pieces', async () => {
    fetched.and.resolveTo(
      line(
        'event: ping\ndata: {"type":"ping"}\n\nevent: data:ch',
        'anged\ndata: {"type":"data:changed","payload":{}}\n\n',
      ),
    );
    stream.start();
    await settle();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('leaves other events alone', async () => {
    fetched.and.resolveTo(line('event: ping\ndata: {"type":"ping"}\n\n'));
    stream.start();
    await settle();
    expect(heard).not.toHaveBeenCalled();
  });

  it('renews a lapsed session', async () => {
    fetched.and.resolveTo(new Response(null, { status: 401 }));
    stream.start();
    await settle();
    expect(auth.refreshAccount).toHaveBeenCalledTimes(1);
  });

  it('stops when the console closes', async () => {
    fetched.and.resolveTo(line());
    stream.start();
    await settle();
    const { signal } = fetched.calls.mostRecent().args[1] as RequestInit;
    stream.stop();
    expect(signal?.aborted).toBeTrue();
  });
});
