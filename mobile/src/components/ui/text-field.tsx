import { forwardRef, useState } from "react";
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { radius, space, useTheme } from "@/theme";
import { Text } from "./text";

interface TextFieldProps extends TextInputProps {
  label: string;
  error?: string | null;
  help?: string;
}

export const TextField = forwardRef<TextInput, TextFieldProps>(function TextField({ label, error, help, style, multiline, ...rest }, ref) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text variant="subhead" weight="600">
        {label}
      </Text>
      {help ? (
        <Text variant="footnote" color="muted">
          {help}
        </Text>
      ) : null}
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={help}
        aria-invalid={!!error}
        placeholderTextColor={colors.muted}
        multiline={multiline}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.foreground,
            backgroundColor: colors.surface,
            borderColor: error ? colors.dangerFg : focused ? colors.primary : colors.border,
          },
          style,
        ]}
      />
      {error ? (
        <Text variant="footnote" color="dangerFg" accessibilityLiveRegion="polite" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: 17 },
  multiline: { minHeight: 110, textAlignVertical: "top", paddingTop: space.md },
});
