import { FormEvent, useState } from 'react';
import {
  Box,
  Button,
  Card,
  Flex,
  Heading,
  IconButton,
  Link,
  Text,
  TextField,
} from '@radix-ui/themes';
import { Auth, authenticate } from './api';
import { ApiRequestError } from './request';
import { ArrowLeftIcon } from '@radix-ui/react-icons';

type Props = {
  mode: 'login' | 'register';
  onAuthenticated: (auth: Auth) => void;
};

export function AuthScreen({ mode, onAuthenticated }: Props) {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState('');
  const [requestError, setRequestError] = useState<ApiRequestError | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    setRequestError(null);

    try {
      const auth = await authenticate(mode, mode === 'register' ? email : identifier, password, username);
      localStorage.setItem('atlas-auth', JSON.stringify(auth));
      onAuthenticated(auth);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Something went wrong');
      setRequestError(error instanceof ApiRequestError ? error : null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: '#fbfaf7',
      }}
    >
      <Card size="3" style={{ width: 'min(420px, 100%)', padding: 32 }}>
        <Flex direction="column" gap="3">
          <nav aria-label="Main navigation">
            <Link href="#/home" size="2"><ArrowLeftIcon style={{ verticalAlign: 'middle', marginRight: 6 }} />Home</Link>
          </nav>
          <Link
            href="#/home"
            style={{
              textDecoration: 'none',
              color: 'inherit',
              fontSize: 21,
              fontWeight: 800,
            }}
          >
            KnowledgeHub
          </Link>

          <Text size="1" weight="bold" color="gray">
            AI KNOWLEDGE BASE
          </Text>

          <Heading as="h1" size="7">
            {mode === 'register' ? 'Create your account' : 'Sign in to KnowledgeHub'}
          </Heading>

          <Text color="gray">
            {mode === 'register'
              ? 'Create an account to start your workspace, upload documents, and get answers with sources.'
              : 'Sign in to access your workspace, documents, and conversations.'}
          </Text>

          <form onSubmit={handleSubmit}>
            <Flex direction="column" gap="3">
              {mode === 'register' && (
                <label>
                  <Text as="div" size="2" weight="bold" style={{ marginBottom: 6 }}>Username</Text>
                  <TextField.Root>
                    <TextField.Input
                      name="username"
                      autoComplete="username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      minLength={3}
                      maxLength={30}
                      pattern="[a-zA-Z0-9_.\-]+"
                      aria-describedby="username-help"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                    />
                  </TextField.Root>
                  <Text as="div" id="username-help" size="1" color="gray" mt="1">3–30 letters, numbers, dots, underscores, or hyphens. You can use this to sign in.</Text>
                </label>
              )}
              <label>
                <Text as="div" size="2" weight="bold" style={{ marginBottom: 6 }}>
                  {mode === 'register' ? 'Email' : 'Email or username'}
                </Text>
                <TextField.Root>
                  <TextField.Input
                    name={mode === 'register' ? 'email' : 'identifier'}
                    type={mode === 'register' ? 'email' : 'text'}
                    autoComplete={mode === 'register' ? 'email' : 'username'}
                    autoCapitalize="none"
                    spellCheck={false}
                    value={mode === 'register' ? email : identifier}
                    onChange={(event) => mode === 'register' ? setEmail(event.target.value) : setIdentifier(event.target.value)}
                    required
                  />
                </TextField.Root>
              </label>

              <div>
                <label htmlFor="password">
                  <Text as="div" size="2" weight="bold" style={{ marginBottom: 6 }}>
                    Password
                  </Text>
                </label>
                <TextField.Root>
                  <TextField.Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    minLength={8}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <TextField.Slot>
                    <IconButton
                      type="button"
                      variant="ghost"
                      color="gray"
                      size="1"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      aria-controls="password"
                      title={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((visible) => !visible)}
                    >
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                        <circle cx="12" cy="12" r="3" />
                        {showPassword && <path d="m3 3 18 18" />}
                      </svg>
                    </IconButton>
                  </TextField.Slot>
                </TextField.Root>
              </div>

              <Button size="3" type="submit" disabled={busy}>
                {busy ? 'Please wait...' : mode === 'register' ? 'Create account' : 'Sign in'}
              </Button>
            </Flex>
          </form>

          <Text size="2" color="gray">
            Just exploring? <Link href="#/demo">Try the demo without an account</Link>.
          </Text>

          <Text size="2" color="gray">
            {mode === 'register' ? 'Already have an account?' : 'New to KnowledgeHub?'}{' '}
            <Button
              variant="ghost"
              size="2"
              type="button"
              disabled={busy}
              onClick={() => { window.location.hash = mode === 'register' ? '/login' : '/register'; }}
            >
              {mode === 'register' ? 'Sign in' : 'Create account'}
            </Button>
          </Text>

          {notice && (
            <Text as="p" role="alert" size="2" color="red">
              {notice}
            </Text>
          )}
          {requestError && (
            <details>
              <summary>Technical details</summary>
              <Text as="p" size="1" color="gray" mt="2" style={{ overflowWrap: 'anywhere' }}>
                {requestError.details.method} {requestError.details.url}<br />
                Page: {requestError.details.pageOrigin}<br />
                {requestError.details.status ? `HTTP ${requestError.details.status}` : requestError.details.kind === 'timeout' ? 'Request timed out' : 'No readable server response'}<br />
                {requestError.details.requestId && <>Request ID: {requestError.details.requestId}<br /></>}
                More details are available in the browser console.
              </Text>
            </details>
          )}
        </Flex>
      </Card>
    </Box>
  );
}
