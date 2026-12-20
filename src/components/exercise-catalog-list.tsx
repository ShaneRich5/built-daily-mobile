import { type ReactElement, useState } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';

import { FormField } from '@/components/form-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { FavoriteButton } from '@/components/ui/favorite-button';
import { Segmented } from '@/components/ui/segmented';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  catalogSections,
  metricLabel,
  searchCatalog,
  type CatalogExercise,
} from '@/lib/exercise-catalog';
import type { Favorites } from '@/lib/favorite-exercises';

type Show = 'all' | 'favorites';

const SHOW_OPTIONS: readonly { value: Show; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'favorites', label: 'Favorites' },
];

type ExerciseCatalogListProps = {
  /** Controlled, so a caller can reuse what was typed — see the add screen. */
  query: string;
  onChangeQuery: (query: string) => void;
  /** Given, every row becomes a button. Omitted, the list is read-only. */
  onSelect?: (exercise: CatalogExercise) => void;
  /** Starred exercises; null or missing hides the stars and the All / Favorites switch. */
  favorites?: Favorites | null;
  /** Rendered under the list — where the empty search lands. */
  footer?: ReactElement;
};

/**
 * The exercise catalog, searchable and grouped by muscle group.
 *
 * Shared by the browse tab and the add-exercise screen so the two cannot drift
 * into ranking or grouping the same search differently.
 */
export function ExerciseCatalogList({
  query,
  onChangeQuery,
  onSelect,
  favorites = null,
  footer,
}: ExerciseCatalogListProps) {
  const theme = useTheme();

  const [show, setShow] = useState<Show>('all');
  const favoritesOnly = favorites !== null && show === 'favorites';
  const matches = searchCatalog(query).filter(
    (exercise) => !favoritesOnly || favorites.ids.has(exercise.id),
  );

  // `SectionList` insists on `data`; the catalog's own shape says `exercises`,
  // which keeps that component detail out of the pure module.
  const sections = catalogSections(matches).map((section) => ({
    title: section.title,
    data: section.exercises,
  }));

  return (
    <SectionList
      sections={sections}
      keyExtractor={(exercise) => exercise.id}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      stickySectionHeadersEnabled={false}
      ListHeaderComponent={
        <View style={styles.header}>
          <FormField
            label="Search"
            value={query}
            onChangeText={onChangeQuery}
            placeholder="Bench press, rdl, treadmill…"
            autoCapitalize="none"
            autoCorrect={false}
            clearButtonMode="while-editing"
          />
          {favorites ? (
            <Segmented
              options={SHOW_OPTIONS}
              value={show}
              onChange={setShow}
              accessibilityLabel="Which exercises to show"
            />
          ) : null}
          {favorites?.error ? (
            <ThemedText type="small" accessibilityRole="alert" style={{ color: theme.danger }}>
              {favorites.error}
            </ThemedText>
          ) : null}
        </View>
      }
      renderSectionHeader={({ section }) => (
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.sectionHeader}>
          {section.title}
        </ThemedText>
      )}
      renderItem={({ item }) => (
        <ExerciseRow exercise={item} onSelect={onSelect} favorites={favorites} />
      )}
      ItemSeparatorComponent={() => (
        <ThemedView style={[styles.separator, { backgroundColor: theme.backgroundElement }]} />
      )}
      ListEmptyComponent={
        favoritesOnly && favorites.ids.size === 0 ? (
          <View style={styles.noFavorites}>
            <ThemedText type="small" themeColor="textSecondary">
              No favorites yet. Tap the star next to an exercise to keep it here.
            </ThemedText>
            <Button
              label="Browse all exercises"
              variant="secondary"
              onPress={() => {
                onChangeQuery('');
                setShow('all');
              }}
            />
          </View>
        ) : (
          <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
            No {favoritesOnly ? 'favorites' : 'exercises'} match “{query.trim()}”.
          </ThemedText>
        )
      }
      ListFooterComponent={footer}
    />
  );
}

function ExerciseRow({
  exercise,
  onSelect,
  favorites,
}: {
  exercise: CatalogExercise;
  onSelect?: (exercise: CatalogExercise) => void;
  favorites: Favorites | null;
}) {
  const body = (
    <ThemedView style={styles.row}>
      <ThemedText numberOfLines={1} style={styles.name}>
        {exercise.name}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {metricLabel(exercise.metric)}
      </ThemedText>
    </ThemedView>
  );

  const main = onSelect ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add ${exercise.name}`}
      onPress={() => onSelect(exercise)}
      style={({ pressed }) => pressed && styles.pressed}>
      {body}
    </Pressable>
  ) : (
    body
  );

  if (!favorites) return main;
  return (
    <View style={styles.favoriteRow}>
      <View style={styles.flex}>{main}</View>
      <FavoriteButton
        name={exercise.name}
        selected={favorites.ids.has(exercise.id)}
        onPress={() => favorites.toggle(exercise.id)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: Spacing.one,
    maxWidth: MaxContentWidth,
    padding: Spacing.three,
    width: '100%',
  },
  header: {
    gap: Spacing.two,
  },
  favoriteRow: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  flex: {
    flex: 1,
  },
  noFavorites: {
    gap: Spacing.two,
    paddingTop: Spacing.three,
  },
  sectionHeader: {
    paddingBottom: Spacing.one,
    paddingTop: Spacing.three,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
    paddingVertical: Spacing.two,
  },
  name: {
    flexShrink: 1,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  empty: {
    paddingTop: Spacing.three,
  },
  pressed: {
    opacity: 0.7,
  },
});
