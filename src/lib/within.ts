/** What the work answers, or nothing when it takes longer than this many milliseconds. */
export async function within<T>(time: number, work: PromiseLike<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout>;
  const enough = new Promise<undefined>((done) => (timer = setTimeout(done, time, undefined)));
  try {
    return await Promise.race([work, enough]);
  } finally {
    clearTimeout(timer!);
  }
}
