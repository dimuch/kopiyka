// Admin-only: the one way to give a user a passkey, see who has one, and take it away (brief 137). The API has no route
// for any of it.
//
//   yarn api passkeys import --file <path> --sha256 <checksum>
//   yarn api passkeys list
//   yarn api passkeys delete --id <number>
//
// The file and its checksum come from the owner's laptop. For production run it on the droplet (deploy/README.md,
// "Passkeys").
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { loadConfig } from '../src/config.js';
import { createDb, type Db } from '../src/db.js';
import { errForLog } from '../src/errForLog.js';
import { deletePasskey, importPasskey, type ImportError, listPasskeys } from '../src/passkeys/admin.js';
import { type PasskeyFileError, readPasskeyFile } from '../src/passkeys/passkeyFile.js';

const USAGE = `Usage: yarn api passkeys import --file <path> --sha256 <checksum>
       yarn api passkeys list
       yarn api passkeys delete --id <number>`;

const Command = z.discriminatedUnion('command', [
  z.strictObject({
    command: z.literal('import'),
    file: z.string().min(1),
    sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  }),
  z.strictObject({ command: z.literal('list') }),
  z.strictObject({ command: z.literal('delete'), id: z.coerce.number().int().positive() }),
]);

function readCommand(): z.infer<typeof Command> | null {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { file: { type: 'string' }, sha256: { type: 'string' }, id: { type: 'string' } },
    });
    if (positionals.length !== 1) return null;
    return Command.safeParse({ ...values, command: positionals[0] }).data ?? null;
  } catch {
    return null; // an unknown option
  }
}

const FILE_ERRORS: Record<PasskeyFileError, string> = {
  checksum: "The file isn't the one that checksum belongs to. Copy it again, and check the checksum where it was made.",
  damaged: "The file isn't a complete passkey file.",
  other_site: 'The passkey was made for another site than WEBAUTHN_RP_ID.',
};
const IMPORT_ERRORS: Record<ImportError, (username: string) => string> = {
  no_such_user: (username) => `No user "${username}" here.`,
  already_stored: () => 'This passkey is already stored.',
  has_passkey: (username) => `"${username}" already has a passkey. Delete it first: passkeys list, then delete --id.`,
  handle_taken: () => 'Another user has the same user handle. Make the passkey again.',
};

/** A refusal to print as it is, without a stack. */
class Refused extends Error {}

/** Runs the command and returns what to print; a refusal throws `Refused` with one clear line. */
async function run(command: z.infer<typeof Command>, db: Db, rpId: string | undefined): Promise<string> {
  switch (command.command) {
    case 'import': {
      if (!rpId) throw new Refused('Set WEBAUTHN_RP_ID and WEBAUTHN_ORIGINS first: the passkey must fit this site.');
      const bytes = await readFile(command.file).catch(() => null);
      if (!bytes) throw new Refused(`Can't read ${command.file}.`);
      const file = readPasskeyFile(bytes, { sha256: command.sha256, rpId });
      if ('error' in file) throw new Refused(FILE_ERRORS[file.error]);
      const imported = await importPasskey(db, file, new Date());
      if ('error' in imported) throw new Refused(IMPORT_ERRORS[imported.error](file.username));
      return `Added passkey #${imported.passkeyId} "${file.name}" for "${file.username}".`;
    }
    case 'list': {
      const passkeys = await listPasskeys(db);
      if (passkeys.length === 0) return 'No passkeys.';
      return passkeys
        .map(({ passkeyId, username, name, createdAt, lastUsedAt }) =>
          [
            `#${passkeyId}`,
            username,
            `"${name}"`,
            `added ${createdAt.toISOString()}`,
            lastUsedAt ? `last used ${lastUsedAt.toISOString()}` : 'never used',
          ].join('  '),
        )
        .join('\n');
    }
    case 'delete': {
      const deleted = await deletePasskey(db, command.id);
      if (!deleted) throw new Refused(`No passkey #${command.id}.`);
      return `Deleted passkey #${command.id} "${deleted.name}" of "${deleted.username}". Delete it in their Passwords app too.`;
    }
  }
}

const command = readCommand();
if (!command) {
  console.error(USAGE);
  process.exit(1);
}

const config = loadConfig();
const db = createDb(config.databaseUrl);
try {
  console.log(await run(command, db, config.passkeys?.rpId));
} catch (err) {
  // Not the raw error: a failed query carries its values, the passkey among them.
  console.error(err instanceof Refused ? err.message : errForLog(err as Error));
  process.exitCode = 1;
} finally {
  await db.end();
}
