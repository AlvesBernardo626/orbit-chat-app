import { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { Button } from '../components/Button';
import { ConnectionBar } from '../components/ConnectionBar';
import { Field } from '../components/Field';
import { FormScreen } from '../components/FormScreen';
import { useApp } from '../state/AppContext';
import { useStore } from '../state/useStore';
import { useSubmit } from '../state/useSubmit';

const DIFFERENT_PASSWORDS = 'As senhas digitadas não são iguais.';
const MIN_PASSWORD = 6;

/** Signing in, creating an account and resetting the password. */
export function AuthScreens() {
  const [view, setView] = useState('login');
  const [username, setUsername] = useState('');

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (view === 'login') return false;
      setView('login');
      return true;
    });
    return () => listener.remove();
  }, [view]);

  const Form = { login: Login, register: Register, reset: Reset }[view];
  return (
    <>
      <ConnectionBar />
      <Form key={view} username={username} setUsername={setUsername} go={setView} />
    </>
  );
}

function UsernameField({ value, onChange }) {
  return <Field label="Nome de usuário" value={value} onChange={onChange} maxLength={24} autoComplete="username" />;
}

function PasswordFields({ label, confirmLabel, password, setPassword, confirm, setConfirm, onSubmit }) {
  return (
    <>
      <Field label={label} value={password} onChange={setPassword} secret maxLength={72} placeholder="Mínimo 6 caracteres" autoComplete="new-password" />
      <Field label={confirmLabel} value={confirm} onChange={setConfirm} secret maxLength={72} placeholder="Digite a senha novamente" autoComplete="new-password" onSubmitEditing={onSubmit} />
    </>
  );
}

function Login({ username, setUsername, go }) {
  const { session } = useApp();
  const { notice } = useStore(session);
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit(session.login, {
    invalid_credentials: 'Usuário ou senha incorretos.',
    other: 'Não foi possível entrar. Tente novamente.',
  });
  const ready = username.trim().length > 0 && password.length > 0;
  const enter = () => ready && submit({ username: username.trim(), password });
  return (
    <FormScreen title="Bem-vindo ao Orbit" intro="Entre com seu nome de usuário e senha." error={error || notice}>
      <UsernameField value={username} onChange={setUsername} />
      <Field label="Senha" value={password} onChange={setPassword} secret autoComplete="current-password" onSubmitEditing={enter} />
      <Button label="Entrar" onPress={enter} busy={busy} disabled={!ready} />
      <View style={styles.links}>
        <Button kind="link" label="Esqueci minha senha" onPress={() => go('reset')} />
        <Button kind="link" label="Criar conta" onPress={() => go('register')} />
      </View>
    </FormScreen>
  );
}

function Register({ username, setUsername, go }) {
  const { session } = useApp();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, error, setError, submit } = useSubmit(session.register, {
    invalid_username: 'Escolha um nome de usuário com pelo menos 2 caracteres.',
    invalid_password: 'A senha deve ter de 6 a 72 caracteres.',
    password_mismatch: DIFFERENT_PASSWORDS,
    username_taken: 'Esse nome de usuário já está em uso. Escolha outro.',
    other: 'Não foi possível criar sua conta. Tente novamente.',
  });
  const ready = username.trim().length >= 2 && password.length >= MIN_PASSWORD && confirm.length >= MIN_PASSWORD;
  const create = () => {
    if (!ready) return;
    if (password !== confirm) { setError(DIFFERENT_PASSWORDS); return; }
    submit({ username: username.trim(), password, confirmPassword: confirm });
  };
  return (
    <FormScreen title="Crie sua conta" intro="Escolha um nome único e uma senha. Você também ganha um número, e é com os dois que seus amigos te adicionam." error={error}>
      <UsernameField value={username} onChange={setUsername} />
      <PasswordFields label="Senha" confirmLabel="Confirmar senha" {...{ password, setPassword, confirm, setConfirm }} onSubmit={create} />
      <Button label="Criar conta" onPress={create} busy={busy} disabled={!ready} />
      <View style={styles.links}><Button kind="link" label="Já tenho uma conta" onPress={() => go('login')} /></View>
    </FormScreen>
  );
}

function Reset({ username, setUsername, go }) {
  const { session } = useApp();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, error, setError, submit } = useSubmit(session.reset, {
    invalid_code: 'Usuário ou código inválido. O código pode ter expirado ou já ter sido usado.',
    invalid_password: 'A senha deve ter de 6 a 72 caracteres.',
    password_mismatch: DIFFERENT_PASSWORDS,
    other: 'Não foi possível redefinir a senha. Tente novamente.',
  });
  const ready = username.trim().length > 0 && code.trim().length > 0 && password.length >= MIN_PASSWORD && confirm.length >= MIN_PASSWORD;
  const reset = () => {
    if (!ready) return;
    if (password !== confirm) { setError(DIFFERENT_PASSWORDS); return; }
    submit({ username: username.trim(), code, password, confirmPassword: confirm });
  };
  return (
    <FormScreen title="Redefinir senha" intro="Use o código de recuperação que você guardou. Se não tiver um, peça ao dono do servidor." error={error}>
      <UsernameField value={username} onChange={setUsername} />
      <Field label="Código de recuperação" value={code} onChange={setCode} maxLength={40} placeholder="XXXX-XXXX-XXXX-XXXX" autoCapitalize="characters" autoComplete="off" />
      <PasswordFields label="Nova senha" confirmLabel="Confirmar nova senha" {...{ password, setPassword, confirm, setConfirm }} onSubmit={reset} />
      <Button label="Redefinir e entrar" onPress={reset} busy={busy} disabled={!ready} />
      <View style={styles.links}><Button kind="link" label="Voltar para entrar" onPress={() => go('login')} /></View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
});
