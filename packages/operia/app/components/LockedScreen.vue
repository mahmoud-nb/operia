<script setup lang="ts">
import { Copy, LockKeyhole, LogIn, RefreshCw, ShieldCheck } from 'lucide-vue-next'
import { applyLocale } from '~/i18n'

// Navigateur pas encore reconnu. En solo : comment ouvrir Operia, sans mot de passe à saisir.
// En équipe : connexion avec son compte, ou choix de son mot de passe à partir d'une invitation,
// puis, avec la double authentification, le code du téléphone ou son premier réglage.
// Dès que la session est ouverte dans un autre onglet, celui-ci reprend tout seul.
const { linkRefused, invitation, toasts, toast } = useApp()
const { t } = useI18n()
const session = ref<{ signedIn: boolean, command: string, locale: string, team: boolean, local: boolean } | null>(null)
const invited = ref<{ name: string, email: string } | null>(null)
const form = ref({ email: '', password: '' })
/** Étape qui suit un mot de passe juste. Le ticket ne donne aucun accès sans le code. */
const next = ref<{ step: 'code' | 'setup', ticket: string, secret: string, qr: { size: number, path: string } } | null>(null)
const code = ref('')
const recovery = ref<string[]>([])
const problem = ref('')
const busy = ref(false)
const command = computed(() => session.value?.command ?? 'operia open')

const post = (body: Record<string, unknown>) => $fetch<any>('/api/session', { method: 'POST', body })

async function check() {
  const value = await $fetch<NonNullable<typeof session.value>>('/api/session').catch(() => null)
  if (!value) return
  // Codes de secours à l'écran : la personne est peut-être partie les ranger, on les laisse affichés.
  if (value.signedIn && !invitation.value && !recovery.value.length) return window.location.reload()
  applyLocale(value.locale)
  session.value = value
}
const onVisible = () => { if (!document.hidden) void check() }

async function during(work: () => Promise<unknown>) {
  busy.value = true
  problem.value = ''
  try {
    await work()
  }
  catch (error: any) {
    problem.value = error?.data?.message ?? t('app.unexpectedError')
  }
  finally {
    busy.value = false
  }
}

/** Page rechargée : rien de ce qu'un compte précédent a affiché ne reste en mémoire. */
const enter = (body: Record<string, unknown>) => during(async () => {
  const result = await post(body)
  invitation.value = ''
  if (result.recovery) recovery.value = result.recovery
  else if (result.signedIn) return reload()
  next.value = result.signedIn ? null : result
  code.value = ''
  void nextTick(() => document.getElementById(result.step === 'setup' ? 'setup-code' : 'sign-code')?.focus({ preventScroll: true }))
})
const reload = () => window.location.reload()
const verify = () => enter({ ticket: next.value!.ticket, code: code.value })
function restart() {
  next.value = null
  invited.value = null
  form.value.password = ''
  problem.value = ''
}
const signIn = () => enter({ email: form.value.email, password: form.value.password })
const accept = () => enter({ invite: invitation.value, password: form.value.password })

async function readInvitation() {
  await during(async () => { invited.value = (await post({ invite: invitation.value })).invite })
  if (!invited.value) invitation.value = ''
}

async function copy() {
  await navigator.clipboard.writeText(command.value)
  toast(t('actions.copied'), 'success')
}

onMounted(async () => {
  // Même thème que le reste de l'interface, dont la mise en page n'est pas encore chargée.
  let stored: string | null = null
  try {
    stored = localStorage.getItem('operia.theme')
  }
  catch { /* stockage indisponible */ }
  document.documentElement.classList.toggle('dark', stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches)
  window.addEventListener('focus', check)
  document.addEventListener('visibilitychange', onVisible)
  await check()
  if (invitation.value) await readInvitation()
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', check)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center p-4">
    <!-- Codes de secours, juste après le premier réglage -->
    <div v-if="recovery.length" class="card w-full max-w-md space-y-4 p-6">
      <ShieldCheck class="size-6 text-brand-500" />
      <h1 class="text-lg font-semibold">{{ t('team.second.codesTitle') }}</h1>
      <RecoveryCodes :codes="recovery" />
      <button class="btn btn-primary w-full justify-center" @click="reload">{{ t('team.second.saved') }}</button>
    </div>

    <!-- Mot de passe juste : code du téléphone, ou premier réglage si l'équipe l'exige -->
    <form v-else-if="next" class="card w-full max-w-md space-y-4 p-6" @submit.prevent="verify">
      <ShieldCheck class="size-6 text-brand-500" />
      <div>
        <h1 class="text-lg font-semibold">{{ t(next.step === 'setup' ? 'team.second.titles.enable' : 'team.second.askTitle') }}</h1>
        <p class="muted mt-1 text-sm leading-relaxed">{{ t(next.step === 'setup' ? 'team.second.setupText' : 'team.second.ask') }}</p>
      </div>
      <AuthenticatorSetup v-if="next.step === 'setup'" v-model="code" :setup="next" />
      <CodeField v-else id="sign-code" v-model="code" recovery />
      <p v-if="problem" class="text-sm text-red-600 dark:text-red-400" role="alert">{{ problem }}</p>
      <button class="btn btn-primary w-full justify-center" :disabled="busy || code.trim().length < 6">{{ t('team.second.verify') }}</button>
      <button type="button" class="btn btn-ghost w-full justify-center" @click="restart">{{ t('team.second.restart') }}</button>
      <details v-if="next.step === 'code'" class="text-sm">
        <summary class="muted cursor-pointer">{{ t('team.second.lost') }}</summary>
        <p class="muted mt-2 leading-relaxed">{{ t('team.second.lostText') }}</p>
        <div v-if="session?.local" class="mt-2">
          <p class="muted leading-relaxed">{{ t('team.signIn.lostOwner') }}</p>
          <code class="mt-2 inline-block rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ command }}</code>
        </div>
      </details>
    </form>

    <!-- Invitation : la personne choisit son mot de passe -->
    <form v-else-if="invited" class="card w-full max-w-md space-y-4 p-6" @submit.prevent="accept">
      <LockKeyhole class="size-6 text-brand-500" />
      <div>
        <h1 class="text-lg font-semibold">{{ t('team.welcome.title', { name: invited.name }) }}</h1>
        <p class="muted mt-1 text-sm leading-relaxed">{{ t('team.welcome.text') }}</p>
      </div>
      <div><label class="label" for="invite-email">{{ t('team.fields.email') }}</label><input id="invite-email" class="input" type="email" autocomplete="username" :value="invited.email" readonly dir="ltr"></div>
      <PasswordField id="invite-password" v-model="form.password" fresh :label="t('team.fields.newPassword')" />
      <p v-if="problem" class="text-sm text-red-600 dark:text-red-400" role="alert">{{ problem }}</p>
      <button class="btn btn-primary w-full justify-center" :disabled="busy || form.password.length < 12"><LogIn class="size-4 rtl:-scale-x-100" /> {{ t('team.welcome.action') }}</button>
    </form>

    <!-- Équipe : connexion avec son compte -->
    <form v-else-if="session?.team" class="card w-full max-w-md space-y-4 p-6" @submit.prevent="signIn">
      <LockKeyhole class="size-6 text-brand-500" />
      <div>
        <h1 class="text-lg font-semibold">{{ t('team.signIn.title') }}</h1>
        <p class="muted mt-1 text-sm">{{ t('team.signIn.text') }}</p>
      </div>
      <p v-if="linkRefused" class="text-sm text-amber-700 dark:text-amber-400" role="alert">{{ t('access.refused') }}</p>
      <div><label class="label" for="sign-email">{{ t('team.fields.email') }}</label><input id="sign-email" v-model="form.email" class="input" type="email" autocomplete="username" required dir="ltr"></div>
      <PasswordField id="sign-password" v-model="form.password" :label="t('team.fields.password')" />
      <p v-if="problem" class="text-sm text-red-600 dark:text-red-400" role="alert">{{ problem }}</p>
      <button class="btn btn-primary w-full justify-center" :disabled="busy || !form.email || !form.password"><LogIn class="size-4 rtl:-scale-x-100" /> {{ t('team.signIn.action') }}</button>
      <details class="text-sm">
        <summary class="muted cursor-pointer">{{ t('team.signIn.lost') }}</summary>
        <p class="muted mt-2 leading-relaxed">{{ t('team.signIn.lostText') }}</p>
        <div v-if="session.local" class="mt-2">
          <p class="muted leading-relaxed">{{ t('team.signIn.lostOwner') }}</p>
          <code class="mt-2 inline-block rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ command }}</code>
        </div>
      </details>
    </form>

    <!-- Solo : ouvrir Operia une fois suffit -->
    <div v-else-if="session" class="card w-full max-w-md p-6">
      <LockKeyhole class="size-6 text-brand-500" />
      <h1 class="mt-3 text-lg font-semibold">{{ t('access.title') }}</h1>
      <p v-if="linkRefused" class="mt-2 text-sm text-amber-700 dark:text-amber-400" role="alert">{{ t('access.refused') }}</p>
      <p v-if="problem" class="mt-2 text-sm text-amber-700 dark:text-amber-400" role="alert">{{ problem }}</p>
      <p class="muted mt-2 text-sm leading-relaxed">{{ t('access.why') }}</p>
      <ul class="mt-4 list-disc space-y-3 ps-5 text-sm leading-relaxed">
        <li>{{ t('access.restart') }}</li>
        <li>
          {{ t('access.command') }}
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <code class="rounded-lg px-3 py-1.5 text-xs" dir="ltr" style="background: var(--surface-2)">{{ command }}</code>
            <button class="btn !py-1 text-xs" @click="copy"><Copy class="size-3.5" /> {{ t('actions.copy') }}</button>
          </div>
        </li>
      </ul>
      <button class="btn mt-5" @click="check"><RefreshCw class="size-4" /> {{ t('access.retry') }}</button>
      <p v-for="item in toasts" :key="item.id" class="muted mt-3 text-xs" role="status">{{ item.text }}</p>
    </div>
  </main>
</template>
