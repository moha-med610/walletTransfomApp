import React from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AlertCircle, Bell, CheckCircle2, Info } from 'lucide-react-native';
import { RootStackParamList } from '../../navigation/types';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFinanceStore } from '../../store/useFinanceStore';
import { formatDateTimeCairo } from '../../utils/format';
import { ScreenContainer } from '../../components/layout/ScreenContainer';
import { ScreenHeader } from '../../components/layout/ScreenHeader';
import { AppCard } from '../../components/ui/AppCard';
import { AppText } from '../../components/ui/AppText';
import { AppButton } from '../../components/ui/AppButton';
import { EmptyState } from '../../components/feedback/FeedbackComponents';
import { radii, spacing } from '../../theme/tokens';
import { workspaceMutationService } from '../../services/workspaceMutationService';

type Props = NativeStackScreenProps<RootStackParamList, 'Notifications'>;

export function NotificationsScreen({ navigation }: Props) {
  const { colors, t, language, rowDir } = useAppTheme();
  const notifications = useFinanceStore((s) => s.notifications);
  const markAllRead = async () => {
    try {
      const result = await workspaceMutationService.markAllNotificationsRead();
      if (!result.ok) Alert.alert(t('error'), result.error ?? t('error'));
      else if (result.warning) Alert.alert(t('success'), result.warning);
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    }
  };
  const markRead = async (id: string) => {
    try {
      const result = await workspaceMutationService.markNotificationRead(id);
      if (!result.ok) Alert.alert(t('error'), result.error ?? t('error'));
      else if (result.warning) Alert.alert(t('success'), result.warning);
    } catch (error) {
      Alert.alert(t('error'), error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title={t('notifications')}
        onBack={() => navigation.goBack()}
        rightAction={
          notifications.some((n) => !n.isRead) ? (
            <AppButton label={t('markAllRead')} size="sm" variant="ghost" onPress={() => void markAllRead()} />
          ) : undefined
        }
      />

      {notifications.length === 0 ? (
        <EmptyState
          icon={<Bell size={26} color={colors.textMuted} />}
          title={t('noData')}
        />
      ) : (
        <View style={styles.list}>
          {notifications.map((n) => {
            const Icon =
              n.type === 'warning' ? AlertCircle : n.type === 'success' ? CheckCircle2 : Info;
            const toneColor =
              n.type === 'warning' ? colors.warning : n.type === 'success' ? colors.success : colors.info;
            const toneBg =
              n.type === 'warning' ? colors.warningSoft : n.type === 'success' ? colors.successSoft : colors.infoSoft;

            return (
              <Pressable key={n.id} onPress={() => void markRead(n.id)} disabled={n.isRead}>
                <AppCard
                  style={{
                    borderColor: n.isRead ? colors.border : colors.primary,
                    backgroundColor: n.isRead ? colors.surface : colors.primarySoft,
                  }}
                >
                  <View style={[styles.row, { flexDirection: rowDir }]}>
                    <View style={[styles.iconBox, { backgroundColor: toneBg }]}>
                      <Icon size={18} color={toneColor} />
                    </View>
                    <View style={styles.flex1}>
                      <AppText variant="body" weight="bold" numberOfLines={1}>
                        {language === 'ar' ? n.titleAr : n.titleEn}
                      </AppText>
                      <AppText variant="caption" color={colors.textSecondary} numberOfLines={2} style={{ marginTop: 2 }}>
                        {language === 'ar' ? n.bodyAr : n.bodyEn}
                      </AppText>
                      <AppText variant="micro" color={colors.textMuted} style={{ marginTop: 6 }}>
                        {formatDateTimeCairo(n.createdAt, language)}
                      </AppText>
                    </View>
                  </View>
                </AppCard>
              </Pressable>
            );
          })}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm, marginTop: spacing.xs },
  row: { gap: spacing.md, alignItems: 'flex-start' },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1, minWidth: 0 },
});
