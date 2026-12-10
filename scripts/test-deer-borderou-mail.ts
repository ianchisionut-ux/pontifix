import assert from 'node:assert/strict'
import {
  DEER_EMAIL_SENDERS, deerEmailDossierEvidence, isDatrEmailAttachment, isDeerEmailSender,
} from '../lib/deer-borderou-shared'
import { extractDeerEmailIdentity, matchDeerAssociation } from '../lib/deer-borderou'

const branchNumber = '9000000000001'
const projectNumber = '9000000000002'

assert.equal(DEER_EMAIL_SENDERS.length, 4)
for (const sender of DEER_EMAIL_SENDERS) assert.equal(isDeerEmailSender(sender.toUpperCase()), true)
assert.equal(isDeerEmailSender('angelica.sabou@distributie-energie.ro.evil.test'), false)
assert.equal(isDeerEmailSender('other@distributie-energie.ro'), false)
assert.equal(isDatrEmailAttachment('DATR002 Casnic Ord.pdf'), true)
assert.equal(isDatrEmailAttachment('DINV906 Instiintare montare.pdf'), false)

const labelled = deerEmailDossierEvidence(`CNP: 1234567890123\nATR nr. ${branchNumber}`, 'DINV906 Instiintare.pdf')
assert.deepEqual(labelled, { dossierNumber: branchNumber, labelled: true })
assert.deepEqual(deerEmailDossierEvidence(`Document pentru ${branchNumber}`, 'DINV901.pdf'), { dossierNumber: branchNumber, labelled: false })
assert.deepEqual(deerEmailDossierEvidence('', `PV_ATR_${projectNumber}.pdf`), { dossierNumber: projectNumber, labelled: true })
assert.equal(deerEmailDossierEvidence(`ATR nr. ${branchNumber}`, `PV_ATR_${projectNumber}.pdf`).dossierNumber, '')
assert.equal(deerEmailDossierEvidence(`ATR nr. ${branchNumber}; dosar ${projectNumber}`, 'DINV900.pdf').dossierNumber, '')
assert.equal(deerEmailDossierEvidence(`ATR nr. ${branchNumber}; referință ${projectNumber}`, 'DINV900.pdf').dossierNumber, '')
assert.equal(deerEmailDossierEvidence('CNP: 1234567890123', 'DINV900.pdf').dossierNumber, '')

assert.equal(extractDeerEmailIdentity('Subiect test, NUME GRESIT.', branchNumber).beneficiary, '')
assert.equal(extractDeerEmailIdentity('Beneficiar: EXEMPLU TEST', branchNumber).beneficiary, 'EXEMPLU TEST')

const branches = [{ id: 'branch-1', fields: { Beneficiar: 'EXEMPLU TEST', ATR: `${branchNumber}/01.01.2026` }, deerSubmission: null }]
const projects = [{ id: 'project-1', beneficiary: 'PROIECT DEMO', deerSubmission: { dossierNumber: projectNumber } }]
assert.deepEqual(matchDeerAssociation(branches, projects, branchNumber, 'EXEMPLU TEST'), { connectionId: 'branch-1', projectId: null })
assert.deepEqual(matchDeerAssociation(branches, projects, projectNumber, 'PROIECT DEMO'), { connectionId: null, projectId: 'project-1' })
assert.equal(matchDeerAssociation(branches, projects, branchNumber, ''), null, 'Un număr fără etichetă și fără beneficiar nu este suficient')
assert.deepEqual(matchDeerAssociation(branches, projects, branchNumber, '', true), { connectionId: 'branch-1', projectId: null })
assert.equal(matchDeerAssociation(branches, projects, branchNumber, 'ALT BENEFICIAR'), null)
assert.equal(matchDeerAssociation(branches, [{ ...projects[0], deerSubmission: { dossierNumber: branchNumber } }], branchNumber, '', true), null)
assert.equal(matchDeerAssociation([...branches, { ...branches[0], id: 'branch-2' }], [], branchNumber, 'EXEMPLU TEST'), null)

console.log('DEER sender, evidence and unique-association checks passed.')
