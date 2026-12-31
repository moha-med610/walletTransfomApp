import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppInput } from '../../components/ui/AppInput';
import { AppButton } from '../../components/ui/AppButton';
import { AppText } from '../../components/ui/AppText';
import { spacing } from '../../theme/tokens';
import { workspaceMutationService } from '../../services/workspaceMutationService';
import { CommissionRulesConfig, CommissionRulesPatch } from '../../domain/types';

type Props = NativeStackScreenProps<RootStackParamList, 'CommissionSettings'>;

export function CommissionSettingsScreen({ navigation }: Props) {
  const { t } = useAppTheme();
  const rules = useFinanceStore((s) => s.commissionRules);
  const [initialRules] = useState(rules);

  const [belowThreshold, setBelowThreshold] = useState(String(rules.withdrawal.belowThresholdAmount));
  const [belowFee, setBelowFee] = useState(String(rules.withdrawal.belowThresholdFee));
  const [stepAmount, setStepAmount] = useState(String(rules.withdrawal.stepAmount));
  const [stepFee, setStepFee] = useState(String(rules.withdrawal.stepFee));
  const [freeAbove, setFreeAbove] = useState(String(rules.deposit.freeAboveAmount));
  const [feeAtOrBelow, setFeeAtOrBelow] = useState(String(rules.deposit.feeAtOrBelow));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const values = [
      Number(belowThreshold),
      Number(belowFee),
      Number(stepAmount),
      Number(stepFee),
      Number(freeAbove),
      Number(feeAtOrBelow),
    ];
    if (
      values.some((value) => !Number.isFinite(value) || value < 0) ||
      Number(belowThreshold) <= 0 ||
      Number(stepAmount) <= 0
    ) {
      Alert.alert(t('error'), t('val_invalid_amount'));
      return;
    }

    const withdrawal: Partial<CommissionRulesConfig['withdrawal']> = {};
    const deposit: Partial<CommissionRulesConfig['deposit']> = {};
    if (Number(belowThreshold) !== initialRules.withdrawal.belowThresholdAmount) {
      withdrawal.belowThresholdAmount = Number(belowThreshold);
    }
    if (Number(belowFee) !== initialRules.withdrawal.belowThresholdFee) {
      withdrawal.belowThresholdFee = Number(belowFee);
    }
    if (Number(stepAmount) !== initialRules.withdrawal.stepAmount) {
      withdrawal.stepAmount = Number(stepAmount);
    }
    if (Number(stepFee) !== initialRules.withdrawal.stepFee) {
      withdrawal.stepFee = Number(stepFee);
    }
    if (Number(freeAbove) !== initialRules.deposit.freeAboveAmount) {
      deposit.freeAboveAmount = Number(freeAbove);
    }
    if (Number(feeAtOrBelow) !== initialRules.deposit.feeAtOrBelow) {
      deposit.feeAtOrBelow = Number(feeAtOrBelow);
    }

    const patch: CommissionRulesPatch = { withdrawal, deposit };
    if (Object.keys(withdrawal).length === 0 && Object.keys(deposit).length === 0) {
      Alert.alert(t('success'), t('rulesSaved'));
      navigation.goBack();
      return;
    }

    setSaving(true);
    try {
      const result = await workspaceMutationService.saveCommissionRules(patch);
      if (!result.ok) {
        Alert.alert(t('error'), result.error ?? t('error'));
        return;
      }
      Alert.alert(t('success'), result.warning ?? t('rulesSaved'));
      navigation.goBack();
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader title={t('commissionSettings')} onBack={() => navigation.goBack()} />

      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">{t('withdrawalRuleTitle')}</AppText>
        <AppInput label={t('belowThreshold')} value={belowThreshold} onChangeText={setBelowThreshold} keyboardType="decimal-pad" />
        <AppInput label={t('belowFee')} value={belowFee} onChangeText={setBelowFee} keyboardType="decimal-pad" />
        <AppInput label={t('stepAmount')} value={stepAmount} onChangeText={setStepAmount} keyboardType="decimal-pad" />
        <AppInput label={t('stepFee')} value={stepFee} onChangeText={setStepFee} keyboardType="decimal-pad" />
      </AppCard>

      <AppCard style={styles.card}>
        <AppText variant="titleMedium" weight="bold">{t('depositRuleTitle')}</AppText>
        <AppInput label={t('freeAbove')} value={freeAbove} onChangeText={setFreeAbove} keyboardType="decimal-pad" />
        <AppInput label={t('feeAtOrBelow')} value={feeAtOrBelow} onChangeText={setFeeAtOrBelow} keyboardType="decimal-pad" />
      </AppCard>


      <AppButton label={t('save')} onPress={handleSave} loading={saving} fullWidth size="lg" />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md, marginBottom: spacing.md },
});
