import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal-page'

export const metadata: Metadata = {
  title: 'Politica de confidențialitate | Elmont',
  description: 'Informații privind prelucrarea datelor personale în platforma Elmont.',
  alternates: { canonical: '/politica-de-confidentialitate' },
}

export default function PrivacyPage() {
  return <LegalPage
    title="Politica de confidențialitate"
    description="Această politică explică ce date sunt prelucrate prin Elmont, de ce sunt necesare și ce drepturi au persoanele vizate."
    updatedAt="13 noiembrie 2026"
    sections={[
      { title: 'Operatorul datelor și date de contact', content: <>
        <p>Operatorul datelor este ELMONT S.A., societate pe acțiuni cu sediul în Str. 22 Decembrie 1989 nr. 113, 450031 Zalău, județul Sălaj, România. Societatea are CUI 9710508 și numărul de înmatriculare la Registrul Comerțului J1997000155315.</p>
        <p>ELMONT S.A. stabilește scopurile prelucrării datelor introduse în platformă. Pentru întrebări privind confidențialitatea sau pentru exercitarea drepturilor privind datele personale, ne puteți scrie la <a className="font-semibold text-blue-600 hover:underline" href="mailto:elmont_zalau@yahoo.com">elmont_zalau@yahoo.com</a>, suna la <a className="font-semibold text-blue-600 hover:underline" href="tel:+40260611192">0260 611 192</a> sau trimite o cerere la adresa sediului de mai sus.</p>
      </> },
      { title: 'Datele prelucrate', content: <>
        <p>În funcție de funcțiile utilizate, putem prelucra: nume și prenume, adresă de email, număr de telefon, funcție, departament, categorie profesională, program de lucru, pontaje, absențe și concedii.</p>
        <p>Pentru cererile de ofertă și mesajele trimise prin site prelucrăm datele de contact, tipul lucrării, localitatea, mesajul și, dacă este atașat, documentul ATR. Pentru gestiunea proiectelor pot fi prelucrate denumirea și datele proiectului, datele beneficiarului, stadiile avizelor și documentele încărcate. Sunt prelucrate și date tehnice necesare autentificării, securității și diagnosticării erorilor.</p>
        <p>În fluxul de semnare DEER prelucrăm documentele dosarului, numele declarat, semnătura desenată pe ecran, confirmările privind parcurgerea și acceptarea documentelor, data și ora, adresa IP, informații despre browser și amprentele criptografice ale PDF-urilor. Linkul privat poate fi deschis fără cont și expiră după șapte zile.</p>
      </> },
      { title: 'Scopurile prelucrării', content: <>
        <p>Datele din cererile de ofertă sunt folosite pentru analiza solicitării, pregătirea ofertei și contactarea solicitantului. Datele din mesajele trimise prin chatul public sunt folosite pentru a răspunde solicitării. Datele din portal sunt utilizate pentru administrarea conturilor și a drepturilor de acces, evidența timpului de lucru, întocmirea foilor de prezență, gestionarea concediilor, realizarea rapoartelor și administrarea proiectelor și documentelor.</p>
        <p>Când un utilizator autorizat alege trimiterea unui SMS din dosarul de branșament, folosim numărul de telefon al beneficiarului, textul mesajului și datele de identificare a dosarului pentru comunicarea stadiului lucrării și evidența trimiterii.</p>
        <p>Dacă integrarea WhatsApp este activată, datele de contact sunt utilizate numai la inițiativa unui utilizator autorizat pentru transmiterea unei actualizări despre proiectul beneficiarului.</p>
        <p>Datele fluxului de semnare sunt folosite pentru prezentarea documentelor beneficiarului, aplicarea semnăturii în locurile configurate și păstrarea dovezii acceptării. Confirmarea documentelor reprezintă acceptarea lor; nu este un consimțământ general pentru alte utilizări ale datelor personale.</p>
      </> },
      { title: 'Temeiurile prelucrării', content: <>
        <p>Prelucrarea poate avea la bază executarea contractului sau a raportului de muncă, îndeplinirea obligațiilor legale ale angajatorului, interesul legitim privind organizarea și securitatea activității și, când este necesar, consimțământul persoanei vizate.</p>
        <p>În cazul documentelor de branșament, datele de semnare sunt prelucrate pentru încheierea sau executarea raportului contractual și pentru dovedirea acestuia, precum și pentru securitatea accesului la linkul privat. Necesitatea unei forme speciale de semnare pentru anumite acte este evaluată separat.</p>
      </> },
      { title: 'Destinatari și furnizori', content: <>
        <p>Datele sunt accesibile numai utilizatorilor autorizați, conform rolurilor atribuite. Pentru funcționarea platformei putem utiliza furnizori de infrastructură și servicii precum Vercel pentru găzduire și stocare, Neon pentru baza de date, furnizori de email și Meta Platforms pentru WhatsApp Business Platform. Dacă este activat gateway-ul SMS, numărul destinatarului și textul mesajului sunt preluate direct de aplicația Elmont SMS de pe telefonul firmei, prin serverul Elmont, pentru expediere prin SIM.</p>
        <p>Acești furnizori prelucrează date numai în măsura necesară serviciilor oferite și potrivit propriilor obligații contractuale și legale.</p>
      </> },
      { title: 'Transferuri internaționale', content: <>
        <p>Unii furnizori pot prelucra date în afara Spațiului Economic European. În asemenea situații sunt utilizate mecanisme legale adecvate, precum decizii de adecvare sau clauze contractuale standard, după caz.</p>
      </> },
      { title: 'Păstrarea datelor', content: <>
        <p>Datele sunt păstrate atât timp cât sunt necesare activității organizației, îndeplinirii obligațiilor legale și soluționării eventualelor cereri sau litigii. Conturile și datele care nu mai sunt necesare pot fi șterse sau anonimizate conform procedurilor interne și termenelor legale aplicabile.</p>
      </> },
      { title: 'Securitate', content: <>
        <p>Folosim măsuri tehnice și organizatorice pentru limitarea accesului, protejarea autentificării, criptarea secretelor de integrare și prevenirea accesului neautorizat. Niciun sistem nu poate elimina complet toate riscurile, iar incidentele sunt analizate și gestionate conform obligațiilor aplicabile.</p>
      </> },
      { title: 'Drepturile persoanelor vizate', content: <>
        <p>În condițiile prevăzute de GDPR, puteți solicita accesul la date, rectificarea, ștergerea, restricționarea prelucrării, portabilitatea sau opoziția. Dacă prelucrarea se bazează pe consimțământ, acesta poate fi retras fără a afecta prelucrarea anterioară.</p>
        <p>Aveți și dreptul de a depune o plângere la Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal.</p>
      </> },
      { title: 'Cookie-uri și autentificare', content: <>
        <p>Elmont utilizează cookie-uri strict necesare pentru autentificare, menținerea sesiunii și securitate. Platforma nu utilizează cookie-uri publicitare în paginile sale operaționale. Detalii despre cookie-uri și stocarea locală sunt disponibile în <a className="font-semibold text-blue-600 hover:underline" href="/politica-cookies">politica de cookie-uri</a>.</p>
      </> },
      { title: 'Actualizarea politicii', content: <>
        <p>Politica poate fi actualizată atunci când se schimbă funcționalitățile sau cerințele legale. Noua versiune este publicată pe această pagină împreună cu data ultimei actualizări.</p>
      </> },
    ]}
  />
}
