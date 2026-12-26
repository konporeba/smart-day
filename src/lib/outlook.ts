import { demo } from './db';
import { fitSize, type Reading, type Trouble } from './screenshot';
import { supabase } from './sync';

/** What to say when a picture was not read. */
export const TROUBLES: Record<Trouble | 'offline', string> = {
  'no-key': 'The key for reading pictures is not saved yet. Save it in Supabase as ANTHROPIC_API_KEY.',
  'bad-key': 'Anthropic did not accept the key. Check the secret ANTHROPIC_API_KEY in Supabase.',
  'no-credit': 'The Anthropic account has no credit left. Add some, then try again.',
  busy: 'Too many requests at the moment. Try again in a minute.',
  slow: 'Reading took too long. Try again, or use a picture with fewer days.',
  'too-big': 'The picture is too large. Take one with fewer days.',
  unreadable: 'No calendar could be read here. Use a sharp picture of the day or week view.',
  'signed-out': 'Your sign-in has run out. Sign in again, then add the picture.',
  offline: 'The server cannot be reached. Check the connection and try again.',
  failed: 'Something went wrong while reading. Try again in a moment.',
};
export class NotRead extends Error {
  constructor(trouble: keyof typeof TROUBLES) {
    super(TROUBLES[trouble] ?? TROUBLES.failed);
  }
}

/** Above this, a picture is sent as a JPEG. */
const HEAVY = 3_000_000;
/** The picture at the size it is read at, drawn anew, so that nothing hidden in the file goes along. */
async function prepare(file: Blob) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new NotRead('unreadable');
  });
  const [width, height] = fitSize(bitmap.width, bitmap.height);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const paint = canvas.getContext('2d')!;
  paint.imageSmoothingQuality = 'high';
  paint.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92));
  let blob = await as('image/png');
  if (!blob || blob.size > HEAVY) blob = await as('image/jpeg');
  if (!blob) throw new NotRead('unreadable');
  const image = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1]!);
    reader.onerror = () => fail(new NotRead('unreadable'));
    reader.readAsDataURL(blob);
  });
  return { image, type: blob.type, width, height };
}

/** Has a picture of a calendar read. SmartDay keeps no copy of it. */
export async function readScreenshot(file: Blob, today: string): Promise<Reading> {
  const picture = await prepare(file);
  if (import.meta.env.DEV && demo) return (await import('@/demo')).demoReading(today);
  const { data, error } = await supabase.functions.invoke('outlook', { body: { ...picture, today } });
  if (!error) return data as Reading;
  const answer = (error as { context?: unknown }).context;
  if (!(answer instanceof Response)) throw new NotRead('offline');
  const { trouble } = (await answer.json().catch(() => ({}))) as { trouble?: Trouble };
  throw new NotRead(trouble ?? (answer.status === 401 ? 'signed-out' : 'failed'));
}
