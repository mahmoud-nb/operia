import agents from './agents'
import approvals from './approvals'
import assist from './assist'
import business from './business'
import chat from './chat'
import clients from './clients'
import common from './common'
import dashboard from './dashboard'
import guide from './guide'
import integrations from './integrations'
import onboarding from './onboarding'
import pilot from './pilot'
import shell from './shell'
import tracking from './tracking'

export default {
  ...common,
  ...shell,
  ...assist,
  ...dashboard,
  ...guide,
  ...chat,
  ...clients,
  ...approvals,
  ...pilot,
  ...business,
  ...agents,
  ...integrations,
  ...tracking,
  ...onboarding,
}
