import Ionicons from '@expo/vector-icons/Ionicons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { auth, db } from '../firebase/config'
import { useAppDialog } from '../context/AppDialogContext'
import { useTheme } from '../context/ThemeContext'

/* -------------------------------------------------------------------------- */
/*                                  Helpers                                   */
/* -------------------------------------------------------------------------- */

const MAX_LENGTH = 2000
const GROUP_WINDOW_MS = 5 * 60 * 1000
const QUICK_STARTERS = [
  'Hi, are you available this week?',
  'Can you help me prepare for my exam?',
  'What are your rates?',
]

const toDate = (value) => {
  if (!value) return null
  if (typeof value.toDate === 'function') return value.toDate()
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

// Pending server timestamps are estimated by Firestore, but fall back to "now" just in case.
const getMs = (message) => (toDate(message.createdAt) || new Date()).getTime()

function formatTime(date) {
  if (!date) return ''
  try {
    return new Intl.DateTimeFormat('en-NG', { hour: 'numeric', minute: '2-digit' }).format(date)
  } catch {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
}

const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`

function formatDayLabel(date) {
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (dayKey(date) === dayKey(today)) return 'Today'
  if (dayKey(date) === dayKey(yesterday)) return 'Yesterday'
  try {
    return new Intl.DateTimeFormat('en-NG', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    }).format(date)
  } catch {
    return date.toDateString()
  }
}

/** Flattens messages into rows: day separators + messages annotated with grouping info. */
function buildRows(messages) {
  const rows = []
  let lastDay = ''
  messages.forEach((message, index) => {
    const date = toDate(message.createdAt) || new Date()
    const key = dayKey(date)
    if (key !== lastDay) {
      rows.push({ type: 'day', id: `day-${key}`, label: formatDayLabel(date) })
      lastDay = key
    }
    const prev = messages[index - 1]
    const next = messages[index + 1]
    const sameAsPrev =
      prev && prev.senderId === message.senderId && dayKey(toDate(prev.createdAt) || date) === key && getMs(message) - getMs(prev) < GROUP_WINDOW_MS
    const sameAsNext =
      next && next.senderId === message.senderId && dayKey(toDate(next.createdAt) || date) === key && getMs(next) - getMs(message) < GROUP_WINDOW_MS
    rows.push({
      type: 'message',
      id: message.id,
      message,
      date,
      isFirstInGroup: !sameAsPrev,
      isLastInGroup: !sameAsNext,
    })
  })
  return rows
}

/* -------------------------------------------------------------------------- */
/*                                   Screen                                   */
/* -------------------------------------------------------------------------- */

export default function ChatScreen() {
  const { colors } = useTheme()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams()
  const tutorId = String(params.tutorId || '')
  const rawName = String(params.tutorName || '')
  const tutorName = rawName && rawName !== 'undefined' ? rawName : 'Tutor'

  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [messageText, setMessageText] = useState('')
  const [sending, setSending] = useState(false)
  const [actionMessage, setActionMessage] = useState(null)
  const [editingMessage, setEditingMessage] = useState(null)

  const listRef = useRef(null)
  const inputRef = useRef(null)
  const shouldScrollRef = useRef(true)
  const prevCountRef = useRef(0)
  const showAlert = useAppDialog()

  const currentUserId = auth.currentUser?.uid
  const canChat = Boolean(currentUserId && tutorId)
  const trimmed = messageText.trim()
  const canSend = trimmed.length > 0 && !sending

  /* ------------------------------ Live messages ---------------------------- */

  useEffect(() => {
    setMessages([])
    setLoading(true)
    setLoadError(false)
    prevCountRef.current = 0
    shouldScrollRef.current = true

    if (!currentUserId || !tutorId) {
      setLoading(false)
      return undefined
    }

    let sent = []
    let received = []
    const ready = { sent: false, received: false }

    const publish = () => {
      setMessages([...sent, ...received].sort((a, b) => getMs(a) - getMs(b)))
      if (ready.sent && ready.received) setLoading(false)
    }
    const mapDocs = (snapshot) =>
      snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data({ serverTimestamps: 'estimate' }),
        pending: d.metadata.hasPendingWrites,
      }))
    const onError = (error) => {
      console.error('Unable to load messages:', error)
      setLoadError(true)
      setLoading(false)
    }

    const unsubSent = onSnapshot(
      query(collection(db, 'messages'), where('senderId', '==', currentUserId), where('recipientId', '==', tutorId)),
      { includeMetadataChanges: true },
      (snapshot) => {
        sent = mapDocs(snapshot)
        ready.sent = true
        setLoadError(false)
        publish()
      },
      onError
    )
    const unsubReceived = onSnapshot(
      query(collection(db, 'messages'), where('senderId', '==', tutorId), where('recipientId', '==', currentUserId)),
      (snapshot) => {
        received = mapDocs(snapshot)
        ready.received = true
        setLoadError(false)
        publish()
      },
      onError
    )

    return () => {
      unsubSent()
      unsubReceived()
    }
  }, [currentUserId, tutorId])

  // Scroll to the newest message only when one actually arrives (not on edits or deletes).
  useEffect(() => {
    if (messages.length > prevCountRef.current) shouldScrollRef.current = true
    prevCountRef.current = messages.length
  }, [messages.length])

  useEffect(() => {
    const event = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const sub = Keyboard.addListener(event, () => {
      shouldScrollRef.current = true
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 60)
    })
    return () => sub.remove()
  }, [])

  const rows = useMemo(() => buildRows(messages), [messages])

  /* -------------------------------- Actions -------------------------------- */

  const cancelEditing = useCallback(() => {
    setEditingMessage(null)
    setMessageText('')
  }, [])

  const handleSend = useCallback(async () => {
    const text = messageText.trim()
    if (!text || sending || !auth.currentUser || !tutorId) return

    // Nothing changed while editing: just close the editor.
    if (editingMessage && text === (editingMessage.text || '').trim()) {
      cancelEditing()
      return
    }

    setSending(true)
    try {
      if (editingMessage) {
        await updateDoc(doc(db, 'messages', editingMessage.id), { text, editedAt: serverTimestamp() })
        setEditingMessage(null)
        setMessageText('')
      } else {
        shouldScrollRef.current = true
        setMessageText('')
        await addDoc(collection(db, 'messages'), {
          senderId: auth.currentUser.uid,
          senderName: auth.currentUser.displayName || 'Student',
          recipientId: tutorId,
          recipientName: tutorName,
          text,
          createdAt: serverTimestamp(),
        })
      }
    } catch (error) {
      console.error('Unable to save message:', error)
      // Put the text back so nothing the person typed is lost.
      if (!editingMessage) setMessageText(text)
      showAlert('Message not sent', 'Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }, [messageText, sending, tutorId, tutorName, editingMessage, cancelEditing, showAlert])

  const startEditing = useCallback((message) => {
    setActionMessage(null)
    setEditingMessage(message)
    setMessageText(message.text || '')
    setTimeout(() => inputRef.current?.focus(), 150)
  }, [])

  const confirmDelete = useCallback(
    (message) => {
      setActionMessage(null)
      showAlert('Delete this message?', 'It will be removed from the conversation for both of you.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteDoc(doc(db, 'messages', message.id))
              if (editingMessage?.id === message.id) cancelEditing()
            } catch (error) {
              console.error('Unable to delete message:', error)
              showAlert('Message not deleted', 'Please try again.')
            }
          },
        },
      ])
    },
    [showAlert, editingMessage, cancelEditing]
  )

  const shareMessage = useCallback(async (message) => {
    setActionMessage(null)
    try {
      await Share.share({ message: message.text || '' })
    } catch (error) {
      console.error('Unable to share message:', error)
    }
  }, [])

  /* -------------------------------- Renderers ------------------------------ */

  const renderRow = ({ item }) => {
    if (item.type === 'day') {
      return (
        <View style={styles.dayWrap}>
          <View style={[styles.dayPill, { backgroundColor: colors.inputBg }]}>
            <Text style={[styles.dayText, { color: colors.textMuted }]}>{item.label}</Text>
          </View>
        </View>
      )
    }

    const { message, date, isFirstInGroup, isLastInGroup } = item
    const isMine = message.senderId === currentUserId
    const isEditing = editingMessage?.id === message.id

    return (
      <View
        style={[
          styles.bubbleRow,
          isMine ? styles.rowRight : styles.rowLeft,
          { marginTop: isFirstInGroup ? 10 : 2 },
        ]}
      >
        <Pressable
          onLongPress={() => setActionMessage(message)}
          delayLongPress={250}
          accessibilityRole="button"
          accessibilityLabel={`${isMine ? 'Your' : `${tutorName}'s`} message: ${message.text}. Long press for options`}
          style={({ pressed }) => [
            styles.bubble,
            {
              backgroundColor: isMine ? colors.primary : colors.card,
              borderColor: isEditing ? colors.text : isMine ? colors.primary : colors.border,
              borderWidth: isEditing ? 2 : 1,
              opacity: pressed ? 0.92 : message.pending ? 0.85 : 1,
            },
            isMine
              ? { borderTopRightRadius: isFirstInGroup ? 18 : 6, borderBottomRightRadius: isLastInGroup ? 5 : 6 }
              : { borderTopLeftRadius: isFirstInGroup ? 18 : 6, borderBottomLeftRadius: isLastInGroup ? 5 : 6 },
          ]}
        >
          <Text selectable style={[styles.bubbleText, { color: isMine ? '#FFFFFF' : colors.text }]}>
            {message.text}
          </Text>

          {isLastInGroup || message.editedAt ? (
            <View style={styles.metaRow}>
              <Text style={[styles.timeText, { color: isMine ? 'rgba(255,255,255,0.8)' : colors.textMuted }]}>
                {formatTime(date)}
                {message.editedAt ? '  •  Edited' : ''}
              </Text>
              {isMine ? (
                <Ionicons
                  name={message.pending ? 'time-outline' : 'checkmark'}
                  size={12}
                  color="rgba(255,255,255,0.85)"
                />
              ) : null}
            </View>
          ) : null}
        </Pressable>
      </View>
    )
  }

  const renderEmpty = () => {
    if (loading) {
      return (
        <View style={styles.emptyState}>
          <ActivityIndicator color={colors.primary} />
        </View>
      )
    }
    if (loadError) {
      return (
        <View style={styles.emptyState}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.inputBg }]}>
            <Ionicons name="cloud-offline-outline" size={30} color={colors.textMuted} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Couldn't load this chat</Text>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            Check your connection. We'll reconnect and show your messages automatically.
          </Text>
        </View>
      )
    }
    return (
      <View style={styles.emptyState}>
        <View style={[styles.emptyIcon, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name="chatbubbles-outline" size={30} color={colors.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Say hello to {tutorName}</Text>
        <Text style={[styles.emptyText, { color: colors.textMuted }]}>
          Ask about availability, topics or prices. Tap a suggestion to get started.
        </Text>
        <View style={styles.starterWrap}>
          {QUICK_STARTERS.map((text) => (
            <Pressable
              key={text}
              onPress={() => {
                setMessageText(text)
                inputRef.current?.focus()
              }}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.starter,
                { backgroundColor: colors.card, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.starterText, { color: colors.text }]}>{text}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    )
  }

  const actionIsMine = actionMessage?.senderId === currentUserId

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'left', 'right', 'bottom']}>
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          hitSlop={6}
          style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.inputBg }, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-back" size={21} color={colors.text} />
        </Pressable>

        <View style={[styles.headerAvatar, { backgroundColor: colors.primaryLight, borderColor: colors.border }]}>
          <Text style={[styles.headerInitial, { color: colors.primary }]}>{tutorName.charAt(0).toUpperCase()}</Text>
        </View>

        <View style={styles.headerTextWrap}>
          <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.text }]}>{tutorName}</Text>
          <Text numberOfLines={1} style={[styles.headerMeta, { color: colors.textMuted }]}>Tutor</Text>
        </View>
      </View>

      {!canChat ? (
        <View style={styles.emptyState}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.inputBg }]}>
            <Ionicons name="lock-closed-outline" size={28} color={colors.textMuted} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Chat unavailable</Text>
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            Sign in and open a tutor profile to start a conversation.
          </Text>
        </View>
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <FlatList
            ref={listRef}
            data={rows}
            keyExtractor={(item) => item.id}
            renderItem={renderRow}
            contentContainerStyle={styles.chatList}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            ListEmptyComponent={renderEmpty}
            onContentSizeChange={() => {
              if (shouldScrollRef.current && rows.length > 0) {
                listRef.current?.scrollToEnd({ animated: prevCountRef.current > 1 })
                shouldScrollRef.current = false
              }
            }}
          />

          <View style={[styles.inputBar, { borderTopColor: colors.border, backgroundColor: colors.surface }]}>
            {editingMessage ? (
              <View style={[styles.editBanner, { backgroundColor: colors.primaryLight }]}>
                <View style={[styles.editIndicator, { backgroundColor: colors.primary }]} />
                <View style={styles.flex}>
                  <Text style={[styles.editBannerTitle, { color: colors.primary }]}>Editing message</Text>
                  <Text numberOfLines={1} style={[styles.editBannerText, { color: colors.text }]}>
                    {editingMessage.text}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel editing"
                  onPress={cancelEditing}
                  hitSlop={8}
                  style={styles.editBannerClose}
                >
                  <Ionicons name="close" size={18} color={colors.textMuted} />
                </Pressable>
              </View>
            ) : null}

            <View style={styles.composerRow}>
              <View style={[styles.inputWrap, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
                <TextInput
                  ref={inputRef}
                  value={messageText}
                  onChangeText={setMessageText}
                  placeholder={`Message ${tutorName}…`}
                  placeholderTextColor={colors.textMuted}
                  maxLength={MAX_LENGTH}
                  multiline
                  style={[styles.input, { color: colors.text }]}
                  accessibilityLabel="Message input"
                />
                {messageText.length > MAX_LENGTH - 200 ? (
                  <Text style={[styles.counter, { color: messageText.length >= MAX_LENGTH ? colors.danger : colors.textMuted }]}>
                    {MAX_LENGTH - messageText.length}
                  </Text>
                ) : null}
              </View>

              <Pressable
                onPress={handleSend}
                disabled={!canSend}
                accessibilityRole="button"
                accessibilityLabel={editingMessage ? 'Save edited message' : 'Send message'}
                style={({ pressed }) => [
                  styles.sendButton,
                  { backgroundColor: canSend ? colors.primary : colors.border },
                  pressed && canSend && { transform: [{ scale: 0.94 }] },
                ]}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name={editingMessage ? 'checkmark' : 'send'} size={18} color="#FFFFFF" />
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      <Modal visible={Boolean(actionMessage)} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setActionMessage(null)}>
        <Pressable style={styles.actionBackdrop} onPress={() => setActionMessage(null)}>
          <Pressable
            style={[
              styles.actionSheet,
              { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            {actionMessage ? (
              <View style={[styles.previewBox, { backgroundColor: colors.inputBg }]}>
                <Text numberOfLines={3} style={[styles.previewText, { color: colors.textMuted }]}>{actionMessage.text}</Text>
              </View>
            ) : null}

            {actionIsMine ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => startEditing(actionMessage)}
                style={({ pressed }) => [styles.sheetAction, pressed && styles.pressed]}
              >
                <Ionicons name="create-outline" size={20} color={colors.text} />
                <Text style={[styles.sheetActionText, { color: colors.text }]}>Edit</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => shareMessage(actionMessage)}
              style={({ pressed }) => [styles.sheetAction, pressed && styles.pressed]}
            >
              <Ionicons name="share-outline" size={20} color={colors.text} />
              <Text style={[styles.sheetActionText, { color: colors.text }]}>Share</Text>
            </Pressable>
            {actionIsMine ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => confirmDelete(actionMessage)}
                style={({ pressed }) => [styles.sheetAction, pressed && styles.pressed]}
              >
                <Ionicons name="trash-outline" size={20} color={colors.danger} />
                <Text style={[styles.sheetActionText, { color: colors.danger }]}>Delete</Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  )
}

/* -------------------------------------------------------------------------- */
/*                                   Styles                                   */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1 },
  pressed: { opacity: 0.7 },

  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  iconButton: { alignItems: 'center', borderRadius: 19, height: 38, justifyContent: 'center', width: 38 },
  headerAvatar: { alignItems: 'center', borderRadius: 21, borderWidth: 1, height: 42, justifyContent: 'center', width: 42 },
  headerInitial: { fontSize: 17, fontWeight: '800' },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 16, fontWeight: '800' },
  headerMeta: { fontSize: 12, marginTop: 1 },

  chatList: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 14, paddingTop: 12, paddingBottom: 14 },
  dayWrap: { alignItems: 'center', marginTop: 14, marginBottom: 4 },
  dayPill: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  dayText: { fontSize: 11, fontWeight: '700' },

  bubbleRow: { flexDirection: 'row' },
  rowLeft: { justifyContent: 'flex-start' },
  rowRight: { justifyContent: 'flex-end' },
  bubble: { borderRadius: 18, maxWidth: '82%', paddingHorizontal: 13, paddingTop: 9, paddingBottom: 8 },
  bubbleText: { fontSize: 14.5, lineHeight: 20 },
  metaRow: { alignItems: 'center', alignSelf: 'flex-end', flexDirection: 'row', gap: 4, marginTop: 4 },
  timeText: { fontSize: 10.5 },

  emptyState: { alignItems: 'center', flex: 1, gap: 10, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 32 },
  emptyIcon: { alignItems: 'center', borderRadius: 32, height: 64, justifyContent: 'center', width: 64 },
  emptyTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  emptyText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  starterWrap: { alignSelf: 'stretch', gap: 8, marginTop: 10 },
  starter: { borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  starterText: { fontSize: 13.5, fontWeight: '600' },

  inputBar: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: 10, paddingHorizontal: 12, paddingTop: 8 },
  composerRow: { alignItems: 'flex-end', flexDirection: 'row', gap: 8 },
  inputWrap: { alignItems: 'flex-end', borderRadius: 22, borderWidth: 1, flex: 1, flexDirection: 'row', minHeight: 46, paddingRight: 12 },
  input: {
    flex: 1,
    fontSize: 15,
    maxHeight: 120,
    minHeight: 44,
    paddingBottom: Platform.OS === 'ios' ? 12 : 10,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 12 : 10,
  },
  counter: { fontSize: 11, fontWeight: '700', paddingBottom: 14 },
  sendButton: { alignItems: 'center', borderRadius: 23, height: 46, justifyContent: 'center', width: 46 },

  editBanner: { alignItems: 'center', borderRadius: 12, flexDirection: 'row', gap: 8, marginBottom: 8, paddingHorizontal: 10, paddingVertical: 8 },
  editIndicator: { alignSelf: 'stretch', borderRadius: 2, width: 3 },
  editBannerTitle: { fontSize: 12, fontWeight: '800' },
  editBannerText: { fontSize: 12.5, marginTop: 1 },
  editBannerClose: { alignItems: 'center', height: 28, justifyContent: 'center', width: 28 },

  actionBackdrop: { backgroundColor: 'rgba(0,0,0,0.4)', flex: 1, justifyContent: 'flex-end' },
  actionSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, paddingHorizontal: 16, paddingTop: 8 },
  sheetHandle: { alignSelf: 'center', borderRadius: 2, height: 4, marginBottom: 12, width: 40 },
  previewBox: { borderRadius: 12, marginBottom: 6, padding: 12 },
  previewText: { fontSize: 13, lineHeight: 18 },
  sheetAction: { alignItems: 'center', flexDirection: 'row', gap: 14, minHeight: 52 },
  sheetActionText: { fontSize: 15.5, fontWeight: '700' },
})