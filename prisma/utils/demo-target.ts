export function getDatabaseTarget() {
  const connectionString = process.env.DB_URL;

  if (!connectionString) {
    throw new Error('Falta DB_URL.');
  }

  const url = new URL(connectionString);
  const username = decodeURIComponent(url.username);

  const target =
    `${username}@${url.hostname}:` + `${url.port || '5432'}${url.pathname}`;

  return { url, username, target };
}

export function validateStorageTarget(confirmation: string | undefined) {
  const storage = process.env.SUPABASE_URL;

  if (!storage || confirmation !== storage) {
    throw new Error('El destino de Storage no fue confirmado.');
  }

  const { url, username } = getDatabaseTarget();

  const storageUrl = new URL(storage);
  const proyecto = storageUrl.hostname.split('.')[0];

  if (
    storageUrl.protocol !== 'https:' ||
    storageUrl.hostname !== `${proyecto}.supabase.co` ||
    !/^[a-z0-9]{20}$/.test(proyecto) ||
    username !== `postgres.${proyecto}` ||
    !url.hostname.endsWith('.pooler.supabase.com')
  ) {
    throw new Error(
      'PostgreSQL y Storage no corresponden al mismo proyecto Supabase.',
    );
  }
}
