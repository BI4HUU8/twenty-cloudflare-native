interface ProbeEnv {
  PROBE_TOKEN?: string;
}

function authorized(request: Request, token: string | undefined): boolean {
  const header = request.headers.get('authorization');
  return Boolean(
    token &&
      header?.startsWith('Bearer ') &&
      header.slice('Bearer '.length) === token,
  );
}

export default {
  async fetch(request: Request, env: ProbeEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/probe' || request.method !== 'POST')
      return Response.json({ error: 'not found' }, { status: 404 });
    if (!authorized(request, env.PROBE_TOKEN))
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    return Response.json(
      { error: 'external network probes are disabled by network policy' },
      { status: 503 },
    );
  },
};
