/**
 * Creates a user account from the command line (Stage 1.3). This is how the
 * first Fleet Manager is created, and how other users are added until invites
 * arrive in Stage 4. It talks to whatever database backend/.env points at.
 *
 *   npm run create-user -- --name "Asha Rao" --email asha@fleet.in --role FleetManager
 *
 * The password is asked for interactively (hidden, never on the command line).
 * For non-interactive use, set TRANSITOPS_PASSWORD instead.
 */
const bcrypt   = require('bcryptjs');
const pool     = require('../db');
const { ROLES } = require('../permissions');
const { isValidEmail, trim } = require('../middleware/validate');

const MIN_PASSWORD = 8;

/** Validates and inserts a user. Returns { id, name, email, role }; throws Error with a readable message. */
async function createUser({ name, email, password, role }) {
  name  = trim(name);
  email = trim(email).toLowerCase();

  if (!name) throw new Error('Name is required (--name).');
  if (!isValidEmail(email)) throw new Error('A valid email is required (--email).');
  if (!ROLES.includes(role)) throw new Error(`Role must be one of: ${ROLES.join(', ')} (--role).`);
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
  }

  const hash = await bcrypt.hash(password, 12);
  try {
    const [result] = await pool.execute(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, hash, role]
    );
    return { id: result.insertId, name, email, role };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new Error(`A user with email ${email} already exists.`);
    throw err;
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const m = argv[i].match(/^--(name|email|role)$/);
    if (m) args[m[1]] = argv[++i];
  }
  return args;
}

// Asks for the password twice without echoing it. One reader for both answers,
// so piped input (two lines) works as well as typing at a terminal.
async function askPasswordTwice() {
  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY),
  });
  rl._writeToOutput = () => {}; // hide what is typed
  const lines = rl[Symbol.asyncIterator]();
  const ask = async question => {
    process.stdout.write(question);
    const { value, done } = await lines.next();
    process.stdout.write('\n');
    if (done) throw new Error('No password entered.');
    return value;
  };
  try {
    return [await ask('Password: '), await ask('Repeat password: ')];
  } finally {
    rl.close();
  }
}

async function main() {
  require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
  const args = parseArgs(process.argv.slice(2));

  let password = process.env.TRANSITOPS_PASSWORD;
  if (!password) {
    const [first, second] = await askPasswordTwice();
    if (first !== second) throw new Error('Passwords do not match.');
    password = first;
  }

  const user = await createUser({ ...args, password });
  console.log(`Created ${user.role} ${user.name} <${user.email}> (id ${user.id}) in database "${process.env.DB_NAME}".`);
}

if (require.main === module) {
  main()
    .catch(err => { console.error(`Error: ${err.message}`); process.exitCode = 1; })
    .finally(() => pool.end());
}

module.exports = { createUser, MIN_PASSWORD };
