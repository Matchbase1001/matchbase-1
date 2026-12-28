import * as DocumentPicker from "expo-document-picker";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, Upload } from "lucide-react-native";
import { View } from "react-native";
import { errorMessage, uploadFile } from "@/api/client";
import { keys } from "@/api/queries";
import { Button, HStack, Text, useToast, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { radius, space, useTheme } from "@/theme";

export type SavedResume = { fileName: string; uploadedAt: string } | null | undefined;

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * The résumé saved on the profile: shows it, and uploads or replaces it (PDF or Word, up to 5 MB).
 * Applications that ask for a résumé attach this one.
 */
export function ResumeCard({ saved, required, error, onSaved }: { saved: SavedResume; required?: boolean; error?: string; onSaved?: (r: SavedResume) => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const upload = useMutation({
    mutationFn: async () => {
      const pick = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (pick.canceled || !pick.assets?.[0]) return null;
      const a = pick.assets[0];
      if (a.size && a.size > MAX_BYTES) throw new Error(t("That file is over 5 MB. Save a smaller PDF and try again."));
      const name = a.name || "resume.pdf";
      const type = a.mimeType || (name.toLowerCase().endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf");
      return uploadFile<{ savedResume: SavedResume }>("/candidate/profile/resume", "resume", { uri: a.uri, name, type });
    },
    onSuccess: (res) => {
      if (!res) return;
      toast.success(t("Résumé saved to your profile"));
      onSaved?.(res.savedResume);
      void qc.invalidateQueries({ queryKey: keys.candidate.all });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <VStack gap={space.sm}>
      <Text variant="headline">
        {t("Résumé")}
        {required ? " *" : ""}
      </Text>
      {saved ? (
        <HStack gap={space.sm} style={{ alignItems: "center", padding: space.sm, borderRadius: radius.md, backgroundColor: colors.positiveBg }}>
          <CheckCircle2 size={20} color={colors.positiveFg} />
          <VStack gap={0} style={{ flex: 1 }}>
            <Text weight="700" numberOfLines={1}>
              {saved.fileName}
            </Text>
            <Text variant="caption" color="muted">
              {t("Saved on your profile · attached to this application")}
            </Text>
          </VStack>
        </HStack>
      ) : (
        <HStack gap={space.sm} style={{ alignItems: "center", padding: space.sm, borderRadius: radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: error ? colors.dangerFg : colors.borderStrong }}>
          <FileText size={20} color={colors.muted} />
          <Text variant="footnote" color="muted" style={{ flex: 1 }}>
            {required ? t("This employer asks for a résumé. Add a PDF or Word file, up to 5 MB.") : t("Add a PDF or Word file, up to 5 MB. It's saved for future applications too.")}
          </Text>
        </HStack>
      )}
      <View>
        <Button
          label={saved ? t("Replace résumé") : t("Upload résumé")}
          icon={Upload}
          variant={saved ? "secondary" : "primary"}
          loading={upload.isPending}
          onPress={() => upload.mutate()}
        />
      </View>
      {error ? (
        <Text variant="footnote" color="dangerFg">
          {error}
        </Text>
      ) : null}
    </VStack>
  );
}
