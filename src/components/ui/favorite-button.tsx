import { Pressable, StyleSheet } from 'react-native';

import { StarIcon } from '@/components/ui/icons';
import { MinTouchTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type FavoriteButtonProps = {
  name: string;
  selected: boolean;
  onPress: () => void;
};

/** The star for one exercise. Sits beside a tappable row, never inside it. */
export function FavoriteButton({ name, selected, onPress }: FavoriteButtonProps) {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Favorite ${name}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <StarIcon
        size={20}
        color={selected ? theme.warningDot : theme.textSecondary}
        fill={selected ? theme.warningDot : 'none'}
        strokeWidth={2}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    height: MinTouchTarget,
    justifyContent: 'center',
    width: MinTouchTarget,
  },
  pressed: {
    opacity: 0.6,
  },
});
