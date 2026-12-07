import { useState } from "react";
import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import type { PublicUser } from "@cowrite/shared";
import { logout, updateProfile } from "../lib/auth";
import { USER_COLORS } from "../lib/format";
import { navigate } from "../lib/router";
import { setTheme, useTheme, type ThemeChoice } from "../lib/theme";
import { Avatar, ErrorText, Menu, MenuItem, MenuSeparator, TextInput } from "./ui";

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/** Account menu: profile (name, cursor colour), theme, sign out. */
export function UserMenu({ user }: { user: PublicUser }) {
  const [name, setName] = useState(user.name);
  const [error, setError] = useState<string | null>(null);
  const theme = useTheme();

  const save = async (input: { name?: string; color?: string }) => {
    setError(null);
    try {
      await updateProfile(input);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed) return setName(user.name);
    if (trimmed !== user.name) void save({ name: trimmed });
  };

  return (
    <Menu label="Account menu" tip="Account" trigger={<Avatar name={user.name} color={user.color} size={30} />}>
      {() => (
        <div className="w-72">
          <div className="flex items-center gap-3 px-2.5 pb-2 pt-2.5">
            <Avatar name={user.name} color={user.color} size={36} />
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink">{user.name}</p>
              <p className="truncate text-[13px] text-ink-3">{user.email}</p>
            </div>
          </div>
          <MenuSeparator />
          <div className="space-y-3 px-2.5 py-2.5">
            <div>
              <label className="mb-1 block text-[13px] font-medium text-ink-2" htmlFor="profile-name">
                Display name
              </label>
              <TextInput
                id="profile-name"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => e.key === "Enter" && saveName()}
                className="!h-9"
              />
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-ink-2">Cursor colour</p>
              <div className="flex flex-wrap gap-1.5">
                {USER_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Cursor colour ${color}`}
                    aria-pressed={color === user.color}
                    onClick={() => void save({ color })}
                    className={`h-6 w-6 rounded-full transition-transform hover:scale-110 ${
                      color === user.color ? "ring-2 ring-ink ring-offset-2 ring-offset-surface" : ""
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-ink-2">Theme</p>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-raised p-1" role="radiogroup" aria-label="Theme">
                {THEMES.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={theme === value}
                    onClick={() => setTheme(value)}
                    className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[13px] font-medium transition-colors ${
                      theme === value ? "bg-surface text-ink shadow-sm" : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <ErrorText>{error}</ErrorText>
          </div>
          <MenuSeparator />
          <MenuItem
            icon={<LogOut size={16} />}
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            Sign out
          </MenuItem>
        </div>
      )}
    </Menu>
  );
}
