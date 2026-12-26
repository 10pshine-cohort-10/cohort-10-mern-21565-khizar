import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  Alert,
  Button,
  IconButton,
  InputAdornment,
  TextField,
} from '@mui/material';
import PageHeading from './PageHeading';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { feedback, submitAuth, type User } from './api';

const credentials = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('I need a valid email address.').max(254)),
  password: z
    .string()
    .min(12, 'My password must have at least 12 characters.')
    .max(128, 'My password can have up to 128 characters.'),
});
const registration = credentials.extend({
  displayName: z
    .string()
    .trim()
    .min(1, 'I need a display name.')
    .max(100, 'My name can have up to 100 characters.'),
});
type Fields = z.infer<typeof credentials> & { displayName?: string };
type Props = {
  signup: boolean;
  notice?: string;
  onLogin: (user: User) => void;
};

export default function AuthForm({ signup, notice, onLogin }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
  } = useForm<Fields>({
    resolver: zodResolver(signup ? registration : credentials),
  });
  const submit = handleSubmit(async (values) => {
    try {
      const user = await submitAuth(signup ? 'register' : 'login', values);
      if (signup)
        void navigate('/login', { replace: true, state: { created: true } });
      else if (user) onLogin(user);
    } catch (error) {
      setError('root', { message: feedback(error) });
    }
  });

  function field(
    id: keyof Fields,
    label: string,
    placeholder: string,
    complete: string,
  ) {
    const { ref, ...props } = register(id);
    const password = id === 'password';
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <TextField
          {...props}
          inputRef={ref}
          id={id}
          autoComplete={complete}
          required
          placeholder={placeholder}
          fullWidth
          disabled={isSubmitting}
          type={
            password && !visible
              ? 'password'
              : id === 'email'
                ? 'email'
                : 'text'
          }
          error={!!errors[id]}
          helperText={
            errors[id]?.message ??
            (password && signup ? '12–128 characters' : undefined)
          }
          slotProps={{
            input: {
              endAdornment: password ? (
                <InputAdornment position="end">
                  <IconButton
                    edge="end"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    onClick={() => setVisible(!visible)}
                  >
                    <svg
                      width="21"
                      height="21"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      {visible && <path d="M3 3l18 18" />}
                    </svg>
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            },
          }}
        />
      </div>
    );
  }

  return (
    <section className="panel">
      <aside className="art" aria-hidden="true">
        <img src="/journal.svg" alt="" />
      </aside>
      <div className="form-side">
        <PageHeading>{signup ? 'Create account' : 'Welcome back'}</PageHeading>
        <p>
          {signup
            ? 'A private place for my ideas and plans.'
            : 'Sign in to pick up where I left off.'}
        </p>
        {errors.root ? (
          <Alert severity="error">{errors.root.message}</Alert>
        ) : (
          !signup &&
          (location.state?.created || notice) && (
            <Alert severity="info" role="status">
              {location.state?.created
                ? 'My account is ready. I can sign in now.'
                : notice}
            </Alert>
          )
        )}
        <form noValidate onSubmit={submit}>
          {signup && field('displayName', 'Display name', 'My name', 'name')}
          {field('email', 'Email address', 'name@example.com', 'email')}
          {field(
            'password',
            'Password',
            signup ? 'Create a password' : 'Enter password',
            signup ? 'new-password' : 'current-password',
          )}
          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={isSubmitting}
          >
            {isSubmitting
              ? 'Please wait…'
              : signup
                ? 'Create account'
                : 'Sign in'}
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M4 12h16m-7-7 7 7-7 7" />
            </svg>
          </Button>
        </form>
        <div className="switch">
          {signup ? 'Already registered?' : 'New here?'}{' '}
          {isSubmitting ? null : (
            <Link to={signup ? '/login' : '/register'}>
              {signup ? 'Sign in' : 'Create an account'}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
