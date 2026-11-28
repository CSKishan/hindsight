/** Channel profiles: save this project's look as a profile, or apply one in a step. */
import {
  type ChannelProfile,
  makeProfile,
  mergeSettingsPatch,
  parseProfile,
  profileJson,
} from '@hindsight/core';
import { settingsUpdate, useStudio } from './store.ts';

export function currentProfile(name?: string, description?: string): ChannelProfile {
  const s = useStudio.getState();
  const opts: Parameters<typeof makeProfile>[2] = { customStyles: s.customStyles };
  if (s.styleBlock.trim()) opts.styleBlock = s.styleBlock;
  if (description) opts.description = description;
  return makeProfile(name ?? `${s.projectName} profile`, s.settings, opts);
}

export const currentProfileJson = (name?: string, description?: string) =>
  profileJson(currentProfile(name, description));

/** Applies a profile; per-video settings (wordmark, range…) are left as they are. */
export function applyProfile(p: ChannelProfile): string {
  const s = useStudio.getState();
  const settings = mergeSettingsPatch(s.settings, p.settings);
  const styles = p.subtitleStyles ?? [];
  const customStyles = [
    ...s.customStyles.filter((c) => !styles.some((x) => x.id === c.id)),
    ...styles,
  ];
  useStudio.setState({
    ...settingsUpdate(s, settings),
    customStyles,
    ...(p.styleBlock !== undefined ? { styleBlock: p.styleBlock } : {}),
  });
  return `Applied the profile “${p.name}”.`;
}

/** Parses and applies; throws a ProfileError with a readable message. */
export const applyProfileText = (text: string): string => applyProfile(parseProfile(text));
