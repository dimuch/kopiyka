import { router } from 'expo-router';
import { PlatformPressable, useNavigationState } from 'expo-router/react-navigation';
import { useState } from 'react';
import { Platform, StyleSheet, Text as NativeText, type PressableProps, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppearance, useColors, useThemedStyles } from '@/appearance/AppearanceContext';
import { Icon } from '@/components/Icon';
import { pressedOpacity } from '@/components/Pressable';
import { Text } from '@/components/Text';
import { readTabs, type TabItem, type TabName, useTabItems } from '@/data/tabItems';
import { tabHref } from '@/tabRoutes';
import { fonts, type Palette, radius, shadow, size, space } from '@/theme';

const isWeb = Platform.OS === 'web';

// Today's icon and badge sizes, from the library bar the tab pages drew before brief 106.
const ICON_BOX = { width: 31, height: 28 };
const ICON_SIZE = 25;
const BADGE_SIZE = ICON_SIZE * 0.75;

/** The floating bar's distance from the screen's bottom: 20, or the home indicator's inset where that's more. */
function barBottom(inset: number): number {
  return Math.max(inset, space.xl);
}

/**
 * The bar's distance from each side: 20, or less on a screen too narrow to give each tab 44pt (seven tabs at 320pt, which
 * an iPhone with Display Zoom has).
 */
function barSide(screenWidth: number, tabCount: number): number {
  return Math.min(space.xl, (screenWidth - tabCount * size.iconButton) / 2);
}

/** The room a page leaves under its scroll view, so the view ends 16pt above the floating tab bar. */
export function useTabBarRoom(): number {
  const insets = useSafeAreaInsets();
  return barBottom(insets.bottom) + size.tabBar + space.lg;
}

/**
 * The tab bar, on the tab pages and on the pages pushed above them (brief 106: one bar for both). `active` and `params`
 * come from `readTabs`; `onTabPress` runs on every plain tab tap, the open tab's included.
 */
export function TabBar({
  active,
  params,
  onTabPress,
}: {
  active: TabName;
  params: Partial<Record<TabName, Record<string, string>>>;
  onTabPress: (tab: TabItem) => void;
}) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { scheme } = useAppearance();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { tabs } = useTabItems();
  const tooltip = useTooltip();
  const side = barSide(width, tabs.length);
  const float = { boxShadow: shadow[scheme].float };

  return (
    // A floating pill over the page (the design system's TabBar); the pages' scroll views end above it (`useTabBarRoom`).
    <View style={[styles.dock, { bottom: barBottom(insets.bottom), left: side, right: side }]}>
      <View role="tablist" style={[styles.pill, float]}>
        {tabs.map((tab, position) => {
          const focused = tab.name === active;
          const { badge, label } = tab;
          const color = focused ? colors.accent : colors.muted;
          return (
            // A link on web, so a Cmd-click or middle click opens the tab in a new browser tab, while a plain click
            // navigates in the app (PlatformPressable only takes plain left clicks). On iOS the href is ignored.
            <PlatformPressable
              key={tab.name}
              href={tabHref(tab.href, params[tab.name])}
              pressOpacity={pressedOpacity}
              // Same roles and names as the library bar: iOS reads "Settings, 1 invite, tab, 7 of 7". The aria props, not
              // accessibility*, because react-native-web only renders aria-label and aria-selected from these. The role
              // comes after PlatformPressable's own `link`, so it wins.
              role={Platform.select({ ios: 'button', default: 'tab' })}
              aria-selected={focused}
              aria-label={Platform.OS === 'ios' ? `${label}, tab, ${position + 1} of ${tabs.length}` : label}
              accessibilityShowsLargeContentViewer
              accessibilityLargeContentTitle={label}
              onPress={() => onTabPress(tab)}
              {...tooltip.triggerProps(tab.name)}
              style={styles.item}
            >
              <View style={ICON_BOX}>
                <View style={styles.icon}>
                  <Icon name={tab.icon} color={color} size={ICON_SIZE} />
                </View>
                {badge !== undefined ? <NativeText style={styles.badge}>{badge}</NativeText> : null}
              </View>
              {tooltip.shown === tab.name ? (
                // Hidden from screen readers, which already read the tab's name.
                <View
                  aria-hidden
                  style={[
                    styles.tooltip,
                    // The first and last grow inwards from their tab's outer edge, so a long title stays in the window.
                    position === 0
                      ? styles.tooltipFirst
                      : position === tabs.length - 1
                        ? styles.tooltipLast
                        : styles.tooltipMiddle,
                  ]}
                >
                  <View style={styles.bubble}>
                    <Text variant="captionMedium" color="bg">
                      {tab.title}
                    </Text>
                  </View>
                </View>
              ) : null}
            </PlatformPressable>
          );
        })}
      </View>
    </View>
  );
}

/** Which tab's title shows above its icon, on web only: the one hovered or reached with the keyboard. */
function useTooltip() {
  const [shown, setShown] = useState<TabName | null>(null);

  function triggerProps(
    name: TabName,
  ): Pick<PressableProps, 'onHoverIn' | 'onHoverOut' | 'onFocus' | 'onBlur' | 'onKeyDown'> {
    // An iPad's trackpad sends hover too.
    if (!isWeb) return {};
    // Reads the state when it runs: react-native-web keeps the leave handler from when the hover began.
    const hide = () => setShown((current) => (current === name ? null : current));
    return {
      onHoverIn: () => setShown(name),
      onHoverOut: hide,
      onFocus: (event) => {
        // On web this is the DOM element, which React Native's type doesn't say. A tap or click focuses the tab too,
        // but only the keyboard makes it :focus-visible.
        const element = event.currentTarget as unknown as Element;
        if (element.matches(':focus-visible')) setShown(name);
      },
      onBlur: hide,
      onKeyDown: (event) => {
        if (event.nativeEvent.key === 'Escape') hide();
      },
    };
  }

  return { shown, triggerProps };
}

/**
 * The tab bar for pages pushed above the tabs (brief 062). A tap leaves the page for that tab, passing the tab's
 * current params so Budget and Income keep their month. `fallback` is the tab shown active when the page was opened
 * from a link, with no tabs underneath.
 */
export function PageTabBar({ fallback }: { fallback: TabName }) {
  const routes = useNavigationState((state) => state.routes);
  const { active, params } = readTabs(routes, fallback);
  return (
    <TabBar
      active={active}
      params={params}
      onTabPress={(tab) => {
        const tabParams = params[tab.name];
        router.dismissTo(tabParams ? { pathname: tab.href, params: tabParams } : tab.href);
      }}
    />
  );
}

function makeStyles(colors: Palette) {
  return StyleSheet.create({
    dock: {
      position: 'absolute',
      pointerEvents: 'box-none',
    },
    pill: {
      flexDirection: 'row',
      height: size.tabBar,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
    },
    item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    icon: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    badge: {
      position: 'absolute',
      top: -3,
      end: -3,
      height: BADGE_SIZE,
      minWidth: BADGE_SIZE,
      borderRadius: radius.pill,
      paddingHorizontal: space.xs,
      overflow: 'hidden',
      textAlign: 'center',
      // Inter at the regular weight the library bar's Badge.js used.
      fontFamily: fonts.regular,
      // Badge.js sizes its text from the badge: layout maths, no role.
      // eslint-disable-next-line no-restricted-syntax
      fontSize: Math.floor((BADGE_SIZE * 3) / 4),
      // Badge.js sizes its text from the badge: layout maths, no role.
      // eslint-disable-next-line no-restricted-syntax
      lineHeight: BADGE_SIZE - 1,
      color: colors.onAccent,
      backgroundColor: colors.accent,
    },
    tooltip: {
      position: 'absolute',
      bottom: '100%',
      paddingBottom: space.xs,
      alignItems: 'center',
      pointerEvents: 'none',
    },
    tooltipFirst: { left: 0, minWidth: '100%' },
    tooltipMiddle: { left: 0, right: 0 },
    tooltipLast: { right: 0, minWidth: '100%' },
    bubble: {
      paddingHorizontal: space.sm,
      paddingVertical: space.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.text,
    },
  });
}
