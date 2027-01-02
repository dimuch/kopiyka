import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/api/apiError';
import { useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ErrorLine } from '@/components/ErrorLine';
import { Pressable } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { fieldStyle, TextField } from '@/components/TextField';
import { loginErrorText, passkeyErrorText } from '@/data/loginError';
import { usePasskeysOn } from '@/data/passkeys';
import { fonts, type Palette, size, space } from '@/theme';

/** The demo (briefs 080, 081): the app with sample data in the browser, no account needed. */
const DEMO_URL = 'https://demo.kopiyka.englishplus.com.ua';

/** Brief 087: a new email asking for a real account, written already encoded. */
const ACCESS_REQUEST_URL = 'mailto:dmytro.kostylov@gmail.com?subject=Kopiyka%20access%20request';

/** Web only (brief 087): the store builds may not point to paying outside their own billing (Apple 3.1.1, 3.1.3; Google
 *  Play), and a price beside a contact link can read as that. */
const OFFERS_ACCESS = Platform.OS === 'web';

export default function Login() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { login, loginWithPasskey } = useAuth();
  const passkeys = usePasskeysOn();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // One sign-in at a time, whichever way.
  const [busy, setBusy] = useState<'password' | 'passkey' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ready = username.trim().length > 0 && password.length > 0 && !busy;

  async function submit() {
    if (!ready) return;
    setBusy('password');
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(loginErrorText(err instanceof ApiError ? err.code : null));
      setPassword('');
    } finally {
      setBusy(null);
    }
  }

  async function submitPasskey() {
    setBusy('passkey');
    setError(null);
    try {
      await loginWithPasskey();
    } catch (err) {
      setError(passkeyErrorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text variant="display">Kopiyka</Text>

          <View style={{ gap: space.lg }}>
            <View style={styles.field}>
              <Text variant="label" color="muted">
                Username
              </Text>
              <TextField
                accessibilityLabel="Username"
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                returnKeyType="next"
                style={styles.input}
                placeholderTextColor={colors.muted}
              />
            </View>
            <View style={styles.field}>
              <Text variant="label" color="muted">
                Password
              </Text>
              <TextField
                accessibilityLabel="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                onSubmitEditing={submit}
                style={[styles.input, styles.passwordInput]}
                placeholder="••••••"
                placeholderTextColor={colors.muted}
              />
            </View>
            <ErrorLine text={error} />
          </View>

          <View style={styles.actions}>
            <Button variant="primary" label="Sign in" busy={busy === 'password'} disabled={!ready} onPress={submit} />
            {passkeys ? (
              <Button
                variant="accentLabel"
                label="Sign in with passkey"
                disabled={busy !== null}
                onPress={submitPasskey}
                style={styles.passkey}
              />
            ) : null}
          </View>

          <Card padding="padded">
            <Text variant="label" color="muted" style={styles.centred}>
              New to Kopiyka?
            </Text>
            <View style={styles.links}>
              <Link href={DEMO_URL} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel="Try it now" style={styles.link}>
                  <Text variant="bodyStrong" color="accent">
                    Try it now
                  </Text>
                </Pressable>
              </Link>
              {OFFERS_ACCESS ? (
                <Link href={ACCESS_REQUEST_URL} asChild>
                  <Pressable accessibilityRole="link" accessibilityLabel="Request access" style={styles.link}>
                    <Text variant="bodyStrong" color="accent">
                      Request access
                    </Text>
                  </Pressable>
                </Link>
              ) : null}
            </View>
            {OFFERS_ACCESS ? (
              <Text variant="label" color="muted" style={styles.centred}>
                Full access: €5 a month
              </Text>
            ) : null}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    body: {
      flexGrow: 1,
      padding: space.xxl,
      justifyContent: 'center',
      gap: space.xxxl,
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
    },
    field: { gap: space.sm },
    input: fieldStyle(colors),
    // The one-time code: big, spaced digits that the scale has no role for (one caller), in the display role's face (800).
    // eslint-disable-next-line no-restricted-syntax
    passwordInput: { fontFamily: fonts.extraBold, fontSize: 26, letterSpacing: 8, fontVariant: ['tabular-nums'] },
    actions: { gap: space.sm },
    passkey: { alignSelf: 'center' },
    centred: { textAlign: 'center' },
    links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
    // A 44pt touch target, as the conventions ask.
    link: {
      minHeight: size.iconButton,
      minWidth: size.iconButton,
      paddingHorizontal: space.lg,
      justifyContent: 'center',
    },
  });
