import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { WalletAccount } from '../../domain/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { workspaceMutationService } from '../../services/workspaceMutationService';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { radii, spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'AccountForm'>;

const PROVIDERS: WalletAccount['provider'][] = [
  'Vodafone Cash',
  'Orange Cash',
  'Etisalat Cash',
  'WE Pay',
  'Other',
];

export function AccountFormScreen({ navigation, route }: Props) {
  const { colors, t, rowDir } = useAppTheme();
  const { accountType, accountId } = route.params;
  const isWallet = accountType === 'wallet';

  const existingWallet = useFinanceStore((s) => s.wallets.find((w) => w.id === accountId));
  const existingInsta = useFinanceStore((s) => s.instaPayAccounts.find((a) => a.id === accountId));
  const isEdit = Boolean(accountId);

  const [name, setName] = useState(isWallet ? existingWallet?.name ?? '' : existingInsta?.name ?? '');
  const [provider, setProvider] = useState<WalletAccount['provider']>(
    existingWallet?.provider ?? 'Vodafone Cash'
  );
  const [phoneNumber, setPhoneNumber] = useState(
    isWallet ? existingWallet?.phoneNumber ?? '' : existingInsta?.phoneNumber ?? ''
  );
  const [ipaAddress, setIpaAddress] = useState(existingInsta?.ipaAddress ?? '');
  const [bankName, setBankName] = useState(existingInsta?.bankName ?? '');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (name.trim().length < 2) {
      setErrorMsg(t('val_required'));
      return;
    }
    if (!/^01[0125][0-9]{8}$/.test(phoneNumber.trim())) {
      setErrorMsg(t('val_invalid_phone'));
      return;
    }
    setErrorMsg('');

    if (!isWallet && (ipaAddress.trim().length < 3 || bankName.trim().length < 2)) {
      setErrorMsg(t('val_required'));
      return;
    }

    setSaving(true);
    try {
      const result = isWallet
        ? await workspaceMutationService.saveWallet(
            { id: accountId, name, provider, phoneNumber },
            isEdit
          )
        : await workspaceMutationService.saveInstaPay(
            { id: accountId, name, ipaAddress, phoneNumber, bankName },
            isEdit
          );
      if (!result.ok) {
        setErrorMsg(result.error ?? t('error'));
        return;
      }
      if (result.warning) Alert.alert(t('success'), result.warning);
      navigation.goBack();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const title = isWallet
    ? isEdit
      ? t('editWallet')
      : t('addWallet')
    : isEdit
      ? t('editInstaPay')
      : t('addInstaPay');

  return (
    <ScreenContainer>
      <ScreenHeader title={title} onBack={() => navigation.goBack()} />

      <AppCard style={styles.card}>
        <AppInput label={t('walletName')} value={name} onChangeText={setName} requiredBadge />

        {isWallet ? (
          <View style={styles.fieldBlock}>
            <AppText variant="caption" weight="semiBold" color={colors.textSecondary}>
              {t('provider')}
            </AppText>
            <View style={[styles.providerWrap, { flexDirection: rowDir }]}>
              {PROVIDERS.map((p) => {
                const active = provider === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => setProvider(p)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceElevated,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <AppText variant="caption" weight="semiBold" color={active ? '#FFFFFF' : colors.textSecondary}>
                      {p}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : (
          <>
            <AppInput label={t('ipaAddress')} value={ipaAddress} onChangeText={setIpaAddress} autoCapitalize="none" requiredBadge />
            <AppInput label={t('bankName')} value={bankName} onChangeText={setBankName} requiredBadge />
          </>
        )}

        <AppInput
          label={t('phoneNumber')}
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          keyboardType="phone-pad"
          placeholder="010xxxxxxxx"
          requiredBadge
        />

        {errorMsg ? (
          <AppText variant="caption" color={colors.danger}>
            {errorMsg}
          </AppText>
        ) : null}

        <AppButton label={t('save')} onPress={handleSave} loading={saving} fullWidth size="lg" />
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg, marginTop: spacing.xs },
  fieldBlock: { gap: spacing.sm },
  providerWrap: { flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radii.full,
    borderWidth: 1,
  },
});
