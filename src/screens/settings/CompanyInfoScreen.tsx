import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { workspaceMutationService } from '../../services/workspaceMutationService';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<RootStackParamList, 'CompanyInfo'>;

export function CompanyInfoScreen({ navigation }: Props) {
  const { t } = useAppTheme();
  const company = useFinanceStore((s) => s.company);

  const [name, setName] = useState(company.name);
  const [phone, setPhone] = useState(company.phone);
  const [email, setEmail] = useState(company.email);
  const [address, setAddress] = useState(company.address);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const result = await workspaceMutationService.updateCompany({ name, phone, email, address });
      if (!result.ok) {
        Alert.alert(t('error'), result.error ?? t('error'));
        return;
      }
      Alert.alert(t('success'), result.warning ?? t('save'));
      navigation.goBack();
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader title={t('companyInfo')} onBack={() => navigation.goBack()} />
      <AppCard style={styles.card}>
        <AppInput label={t('companyName')} value={name} onChangeText={setName} />
        <AppInput label={t('phoneNumber')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <AppInput label={t('email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
        <AppInput label={t('address')} value={address} onChangeText={setAddress} multiline />
        <AppButton label={t('save')} onPress={handleSave} loading={saving} fullWidth size="lg" />
      </AppCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.lg, marginTop: spacing.xs },
});
