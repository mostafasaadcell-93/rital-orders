// Products of an order with their factory + "received" switch + problem reports.
//   worker  -> switches each product ON when it arrives, reports problems
//   manager -> sees it all live (read only), can mark a problem as fixed
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { clearItemIssue, fetchOrderSends, reportItemIssue, setItemReceived } from "@/lib/api";
import { ask, say } from "@/lib/dialog";
import { when } from "@/lib/format";
import { friendlyError } from "@/lib/supabase";
import { C, R } from "@/lib/theme";
import { factoryLabel, type OrderItem, type OrderStatus } from "@/lib/types";
import { ItemsView } from "./order-bits";
import { Btn, Field } from "./ui";
import { t } from "@/lib/i18n";

type Props = {
  items: OrderItem[];
  status: OrderStatus;
  mode: "worker" | "manager" | "viewer"; // viewer = the accountant: read only
  prices?: Record<string, number>;
  currency?: string;
  onChanged: () => Promise<void> | void;
};

export function TrackedItems({
  items,
  status,
  mode,
  prices,
  currency,
  onChanged,
}: Props) {
  const [busyId, setBusyId] = useState<string | null>(null);
  // switchOff: the order was delivered and this product broke -> report it, then switch it OFF
  const [reporting, setReporting] = useState<{ item: OrderItem; switchOff: boolean } | null>(null);
  const locked = status === "delivered";
  // 🏭 which factory each product was sent to (from its factory PDF)
  const orderId = items[0]?.order_id;
  const [sentTo, setSentTo] = useState<Record<string, { name: string; name_ar: string | null }>>({});
  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    fetchOrderSends(orderId)
      .then((sends) => {
        const m: Record<string, { name: string; name_ar: string | null }> = {};
        for (const snd of sends) for (const id of snd.item_ids) if (snd.factory) m[id] = snd.factory; // the latest PDF wins
        if (alive) setSentTo(m);
      })
      .catch(() => {}); // not allowed to see it: no factory line
    return () => {
      alive = false;
    };
  }, [orderId, items]);

  async function toggle(it: OrderItem, on: boolean) {
    if (!on && status === "delivered") {
      setReporting({ item: it, switchOff: true }); // asks what happened first
      return;
    }
    if (
      !on &&
      !(await ask(
        t("Switch it OFF?"),
        t('"{0}" will count as NOT received.', [it.name.split("\n")[0]]),
        t("Switch OFF"),
      ))
    )
      return;
    setBusyId(it.id);
    try {
      const newStatus = await setItemReceived(it.id, on);
      await onChanged();
      if (on && newStatus === "in_stock" && status === "pending")
        say(
          t("All products received ✅"),
          t(
            'The order is now In Stock. When it is packed and on the truck, tap "Packaged & on the truck".',
          ),
        );
    } catch (e) {
      say(t("Could not update"), friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  async function clear(it: OrderItem) {
    if (
      !(await ask(
        t("Problem fixed?"),
        t('The problem on "{0}" will be marked as fixed.', [
          it.name.split("\n")[0],
        ]),
        t("Yes, fixed"),
      ))
    )
      return;
    setBusyId(it.id);
    try {
      await clearItemIssue(it.id);
      await onChanged();
    } catch (e) {
      say(t("Could not update"), friendlyError(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <ItemsView
        items={items}
        prices={prices}
        currency={currency}
        footer={(it) => (
          <ItemTracking
            it={it}
            factory={it.factory ? null : (sentTo[it.id] ?? null)}
            mode={mode}
            locked={locked}
            busy={busyId === it.id}
            onToggle={(on) => toggle(it, on)}
            onReport={() => setReporting({ item: it, switchOff: false })}
            onClear={() => clear(it)}
          />
        )}
      />
      {reporting ? (
        <ReportModal
          item={reporting.item}
          switchOff={reporting.switchOff}
          onClose={() => setReporting(null)}
          onSent={async () => {
            setReporting(null);
            await onChanged();
          }}
        />
      ) : null}
    </>
  );
}

function ItemTracking({
  it,
  factory,
  mode,
  locked,
  busy,
  onToggle,
  onReport,
  onClear,
}: {
  it: OrderItem;
  factory: { name: string; name_ar: string | null } | null; // the factory it was sent to (if not already shown)
  mode: "worker" | "manager" | "viewer"; // viewer = the accountant: read only
  locked: boolean;
  busy: boolean;
  onToggle: (on: boolean) => void;
  onReport: () => void;
  onClear: () => void;
}) {
  const on = !!it.received_at;
  return (
    <View style={{ marginTop: 10, gap: 8 }}>
      {factory ? (
        <View style={[st.chip, st.facChip]}>
          <Text style={[st.chipText, { color: C.wine }]}>🏭 {factoryLabel(factory)}</Text>
        </View>
      ) : !it.factory && !on && mode === "manager" ? ( // workers / the accountant can't see the sends yet: say nothing
        <View style={[st.chip, st.facChip]}>
          <Text style={[st.chipText, { color: C.muted }]}>{t("🏭 No factory PDF sent yet")}</Text>
        </View>
      ) : null}
      {mode === "worker" ? (
        <Pressable
          disabled={(locked && !on) || busy}
          onPress={() => onToggle(!on)}
          style={({ pressed }) => [
            st.switchRow,
            on ? st.switchOn : st.switchOff,
            pressed && { opacity: 0.85 },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[st.switchLabel, on && { color: GREEN }]}>
              {on ? t("✅ Received from factory") : t("⏳ Not received yet")}
            </Text>
            <Text style={st.switchSub}>
              {on
                ? when(it.received_at)
                : locked
                  ? ""
                  : t("Switch ON when it arrives")}
            </Text>
          </View>
          {busy ? (
            <ActivityIndicator
              color={C.wine}
              style={{ marginHorizontal: 10 }}
            />
          ) : null}
          {/* the switch itself always reads left→right (ON = thumb on the right), also in Arabic */}
          <View style={{ direction: "ltr" }}>
            <Switch
              value={on}
              disabled={(locked && !on) || busy}
              onValueChange={onToggle}
              trackColor={{ false: "#D6CFCD", true: "#7CCB98" }}
              thumbColor={on ? GREEN : "#FFFFFF"}
              ios_backgroundColor="#D6CFCD"
            />
          </View>
        </Pressable>
      ) : (
        <View style={[st.chip, on ? st.chipOn : st.chipOff]}>
          <Text style={[st.chipText, { color: on ? GREEN : "#8A5A00" }]}>
            {on
              ? t("✅ Received · {0}", [when(it.received_at)])
              : t("⏳ Waiting from the factory")}
          </Text>
        </View>
      )}

      {it.issue ? (
        <View style={st.issue}>
          <Text style={st.issueTitle}>{t("⚠️ Problem reported")}</Text>
          <Text style={st.issueText}>{it.issue}</Text>
          <Text style={st.issueMeta}>
            {it.issuer?.full_name ?? t("Worker")} · {when(it.issue_at)}
          </Text>
          {mode !== "viewer" ? (
            <Btn
              title={busy ? t("Saving…") : t("👍 Mark as fixed")}
              kind="ghost"
              style={{ marginTop: 8 }}
              disabled={busy}
              onPress={onClear}
            />
          ) : null}
        </View>
      ) : null}

      {mode === "worker" ? (
        <Pressable
          onPress={onReport}
          hitSlop={8}
          style={{ alignSelf: "flex-start" }}
        >
          <Text style={st.report}>
            {it.issue
              ? t("✏️ Change the problem message")
              : t("⚠️ Report a problem with this product")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ReportModal({
  item,
  switchOff,
  onClose,
  onSent,
}: {
  item: OrderItem;
  switchOff: boolean;
  onClose: () => void;
  onSent: () => void;
}) {
  const [msg, setMsg] = useState(item.issue ?? "");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!msg.trim())
      return say(
        t("Write the problem"),
        t('e.g. "Wrong color, came beige not grey" or "Leg broken".'),
      );
    setBusy(true);
    try {
      await reportItemIssue(item.id, msg);
      if (switchOff) await setItemReceived(item.id, false); // delivered order goes back to Pending
      onSent();
    } catch (e) {
      say(t("Could not send"), friendlyError(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        style={{ flex: 1, backgroundColor: C.bg }}
        edges={["top", "bottom"]}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={{ padding: 16, flex: 1 }}>
            <Text style={st.mTitle}>
              {switchOff ? t("↩️ What happened to it?") : t("⚠️ Report a problem")}
            </Text>
            <Text style={st.mSub}>
              {item.name.split("\n")[0]}
              {item.factory
                ? t("\n🏭 From {0}{1}", [
                    item.factory.name,
                    item.factory.name_ar ? ` · ${item.factory.name_ar}` : "",
                  ])
                : ""}
            </Text>
            <Text style={st.mHint}>
              {switchOff
                ? t("The product switches OFF and the order goes back to Pending. The owner sees it right away.")
                : t("The owner sees it right away.")}
            </Text>
            <Field
              label={t("What is wrong?")}
              value={msg}
              onChangeText={setMsg}
              multiline
              autoFocus
              placeholder={t(
                "e.g. Wrong color, came beige not grey. Scratch on the left arm.",
              )}
            />
          </View>
          <View style={st.bar}>
            <Btn
              title={t("Cancel")}
              kind="ghost"
              style={{ flex: 1 }}
              onPress={onClose}
            />
            <Btn
              title={t("Send to owner")}
              style={{ flex: 1.4 }}
              busy={busy}
              onPress={send}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const GREEN = "#1E7A43";
const st = StyleSheet.create({
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: R.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1.5,
  },
  switchOff: { borderColor: "#E5DCD9", backgroundColor: "#FAF7F6" },
  switchOn: { borderColor: "#9FD8B3", backgroundColor: "#E9F7EE" },
  switchLabel: { fontSize: 16, fontWeight: "800", color: C.ink },
  switchSub: { fontSize: 12, color: C.muted, marginTop: 2 },
  chip: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipOn: { backgroundColor: "#E2F4E9" },
  chipOff: { backgroundColor: "#FDF1D8" },
  facChip: { backgroundColor: "#F6EEEC" },
  chipText: { fontSize: 13, fontWeight: "700" },
  issue: {
    backgroundColor: "#FBE9E7",
    borderRadius: R.md,
    padding: 12,
    borderWidth: 1,
    borderColor: "#F2C3BC",
  },
  issueTitle: { color: C.danger, fontWeight: "800", fontSize: 14 },
  issueText: { color: C.ink, fontSize: 15, marginTop: 4, lineHeight: 21 },
  issueMeta: { color: C.muted, fontSize: 12, marginTop: 4 },
  report: { color: C.danger, fontWeight: "700", fontSize: 14 },
  mTitle: { fontSize: 22, fontWeight: "800", color: C.ink },
  mSub: {
    fontSize: 15,
    color: C.ink,
    marginTop: 6,
    fontWeight: "600",
    lineHeight: 21,
  },
  mHint: { fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 14 },
  bar: {
    flexDirection: "row",
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
});
