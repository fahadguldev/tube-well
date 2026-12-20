import { useI18n } from '../lib/i18n';
import { useSyncStatus } from '../lib/hooks';
import { useOnline } from '../lib/device';
import { Icon } from './Icon';
import { settings } from '../lib/settings';

/** Quiet status line. Never a pop-up: data is always safe on the phone. */
export function SyncBadge() {
  const s = useSyncStatus();
  const online = useOnline();
  const { t } = useI18n();
  let icon = 'check';
  let label = t('syncOff');
  let tone = 'text-ink-mute';
  if (settings.testMode) {
    label = t('syncPractice');
    tone = 'text-wheat-600';
  } else if (s.state === 'signed-out') {
    // The cloud is set up but nobody is signed in: records are NOT backed up. Say so plainly.
    icon = 'cloud';
    label = t('syncSignedOut');
    tone = 'text-owe-600';
  } else if (s.state !== 'off') {
    if (!online || s.state === 'offline') {
      icon = 'cloud';
      label = s.pending ? t('syncPending', { n: s.pending }) : t('syncOffline');
      tone = 'text-wheat-600';
    } else if (s.state === 'syncing') {
      icon = 'cloud';
      label = t('syncSyncing');
    } else if (s.state === 'error' || s.pending > 0) {
      icon = 'cloud';
      label = s.pending ? t('syncPending', { n: s.pending }) : t('syncError');
      tone = 'text-wheat-600';
    } else {
      icon = 'cloud';
      label = t('syncSynced');
      tone = 'text-field-600';
    }
  }
  return (
    <div className={`flex items-center gap-1 text-[13px] font-bold ${tone}`}>
      <Icon name={icon} size={14} stroke={2.6} />
      <span className="truncate">{label}</span>
    </div>
  );
}
