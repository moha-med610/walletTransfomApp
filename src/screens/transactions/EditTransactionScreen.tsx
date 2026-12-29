import React from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppText } from '../../components/ui/AppText';

type Props = NativeStackScreenProps<RootStackParamList, 'EditTransaction'>;

export function EditTransactionScreen({ navigation }: Props) {
  const { t } = useAppTheme();
  return (
    <ScreenContainer>
      <ScreenHeader title={t('editTransaction')} onBack={() => navigation.goBack()} />
      <AppText>{t('transactionEditUnavailable')}</AppText>
    </ScreenContainer>
  );
}
