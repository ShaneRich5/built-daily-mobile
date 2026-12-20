import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ActionRow } from '@/components/ui/action-row';
import { Button } from '@/components/ui/button';
import { CalendarIcon, ChevronDownIcon } from '@/components/ui/icons';
import { Pill } from '@/components/ui/pill';
import { Segmented } from '@/components/ui/segmented';
import { SheetFrame } from '@/components/ui/sheet';
import { useTheme } from '@/hooks/use-theme';
import { addDays } from '@/lib/date-keys';
import {
  destinationLabel,
  type LeftoverChoice,
  type LeftoverDestination,
  leftoverMeta,
  type PlannedDay,
} from '@/lib/session/leftovers';
import type { SessionExercise } from '@/lib/session/session-model';

type FinishLeftoversPanelProps = {
  workoutTitle: string;
  /** "3 exercises · 11 sets" for what was done. */
  summary: string;
  items: readonly SessionExercise[];
  /** Planned workouts leftovers can join; "loading" while they are looked up. */
  upcoming: readonly PlannedDay[] | 'loading';
  todayKey: string;
  destination: LeftoverDestination;
  onDestinationChange: (destination: LeftoverDestination) => void;
  choices: Record<string, LeftoverChoice>;
  onChoose: (lineId: string, choice: LeftoverChoice) => void;
  finishing: boolean;
  onFinish: () => void;
  onKeepGoing: () => void;
};

const CHOICES: readonly { value: LeftoverChoice; label: string }[] = [
  { value: 'next', label: 'Next time' },
  { value: 'later', label: 'Later' },
  { value: 'drop', label: 'Drop' },
];

/** Days offered for a new workout, as when moving one; further out belongs in the planner. */
const DAYS_AHEAD = 7;

/**
 * E3: done, and here is what you didn't get to. Next time, Later or Drop for
 * each, and which day "Next time" means.
 */
export function FinishLeftoversPanel({
  workoutTitle,
  summary,
  items,
  upcoming,
  todayKey,
  destination,
  onDestinationChange,
  choices,
  onChoose,
  finishing,
  onFinish,
  onKeepGoing,
}: FinishLeftoversPanelProps) {
  const theme = useTheme();
  const [pickingDay, setPickingDay] = useState(false);
  const loading = upcoming === 'loading';
  const destinations: LeftoverDestination[] = loading
    ? []
    : [
        ...upcoming.map((day) => ({ kind: 'planned' as const, day })),
        ...Array.from({ length: DAYS_AHEAD }, (_, i) => ({
          kind: 'day' as const,
          dateKey: addDays(todayKey, i + 1),
        })),
      ];

  return (
    <SheetFrame
      title={`Nice work. ${workoutTitle}’s in.`}
      subtitle={summary}
      fill
      footer={
        <View style={styles.footer}>
          <Button
            label="Finish workout"
            size="lg"
            busy={finishing}
            disabled={loading}
            onPress={onFinish}
          />
          <Button label="Keep going" variant="ghost" size="sm" onPress={onKeepGoing} />
        </View>
      }>
      <ScrollView contentContainerStyle={styles.body}>
        <ThemedText type="overline" themeColor="textSecondary">
          You didn’t get to these
        </ThemedText>
        {loading ? (
          <ActivityIndicator />
        ) : (
          <View style={[styles.destination, { borderColor: theme.border }]}>
            <ActionRow
              label={destinationLabel(destination)}
              detail="Next time"
              icon={CalendarIcon}
              accessibilityLabel={`Next time is ${destinationLabel(destination)}. Change`}
              trailing={<ChevronDownIcon size={18} color={theme.textSecondary} strokeWidth={2} />}
              onPress={() => setPickingDay((open) => !open)}
            />
            {pickingDay
              ? destinations.map((option) => (
                  <ActionRow
                    key={option.kind === 'planned' ? option.day.entryId : option.dateKey}
                    label={destinationLabel(option)}
                    selected={destinationLabel(option) === destinationLabel(destination)}
                    onPress={() => {
                      onDestinationChange(option);
                      setPickingDay(false);
                    }}
                  />
                ))
              : null}
          </View>
        )}
        {items.map((item) => (
          <View
            key={item.lineId}
            style={[styles.row, { borderColor: theme.border, backgroundColor: theme.surface }]}>
            <View style={styles.rowTitle}>
              <View style={styles.flex}>
                <ThemedText type="label" numberOfLines={1}>
                  {item.exercise.name}
                </ThemedText>
                {loading ? null : (
                  <ThemedText type="caption" numberOfLines={1}>
                    {leftoverMeta(item, choices[item.lineId], destination)}
                  </ThemedText>
                )}
              </View>
              <Pill label={item.section === 'maybe' ? 'Maybe' : 'Plan'} tone="neutral" />
            </View>
            {loading ? null : (
              <Segmented
                options={CHOICES}
                value={choices[item.lineId] ?? 'drop'}
                onChange={(choice) => onChoose(item.lineId, choice)}
                accessibilityLabel={`What to do with ${item.exercise.name}`}
              />
            )}
          </View>
        ))}
        <ThemedText type="caption" themeColor="textSecondary">
          Later puts it in Unscheduled. Sets you did stay in this workout. Maybes default to Drop,
          and dropping is never counted as missed.
        </ThemedText>
      </ScrollView>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 10,
    paddingBottom: 12,
  },
  destination: {
    borderRadius: 12,
    borderWidth: 1,
  },
  row: {
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
    padding: 12,
  },
  rowTitle: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  footer: {
    alignItems: 'center',
    gap: 4,
  },
});
