import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "DZ-rami pour Android",
  description: "Télécharger et installer DZ-rami sur Android, sans Google Play.",
};

/** Always the APK attached to the latest GitHub release. */
const APK_URL = "https://github.com/YOUCEF-MADOUI/DZ-rami/releases/latest/download/dz-rami.apk";
const VERSION = "1.8.4";

export default function AndroidDownloadPage() {
  return (
    <main className="h-dvh overflow-y-auto">
      <div className="mx-auto flex max-w-xl flex-col gap-6 px-5 py-10">
        <header className="text-center">
          <h1 className="text-3xl font-bold text-amber-400">DZ-rami pour Android</h1>
          <p className="mt-2 text-slate-300">Rami algérien, en solo, à 2 contre 2 ou en ligne avec tes amis.</p>
        </header>

        <a
          href={APK_URL}
          className="rounded-xl bg-amber-500 px-6 py-4 text-center text-lg font-semibold text-slate-900 shadow hover:bg-amber-400"
        >
          Télécharger l’APK (version {VERSION})
        </a>

        <section className="rounded-xl bg-slate-800 p-5">
          <h2 className="mb-3 text-lg font-semibold">Installer en 3 étapes</h2>
          <ol className="list-decimal space-y-2 pl-5 text-slate-200">
            <li>Appuie sur le bouton ci-dessus depuis ton téléphone Android.</li>
            <li>
              Ouvre le fichier téléchargé. La première fois, Android demande d’autoriser l’installation depuis ton
              navigateur : accepte pour cette application seulement.
            </li>
            <li>Appuie sur « Installer », puis ouvre DZ-rami.</li>
          </ol>
        </section>

        <section className="rounded-xl bg-slate-800 p-5 text-slate-300">
          <h2 className="mb-3 text-lg font-semibold text-white">Bon à savoir</h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>Une connexion internet (Wi-Fi ou 4G) est nécessaire pour jouer, dans tous les modes.</li>
            <li>Effets sonores inclus : tu peux les couper dans les Paramètres.</li>
            <li>
              À partir de la 1.3.0, l’app vérifie à chaque ouverture s’il existe une nouvelle version et l’installe pour toi
              (un appui sur « Installer »). Si tu as une version plus ancienne, installe la 1.3.0 une dernière fois à la main.
            </li>
            <li>Le multijoueur en ligne marche en Wi-Fi comme en 4G.</li>
            <li>Parle avec tes amis pendant les parties en ligne : touche 🎤📷 pour activer ou couper ton son et ta caméra.</li>
            <li>Le bon bouton s’affiche toujours au même endroit (Piocher, Annuler CHOP, Défausser), et ⓘ donne les infos et astuces.</li>
            <li>
              Pour mettre à jour, télécharge simplement la nouvelle version et installe-la par-dessus : tes réglages
              sont conservés. Si l’app affiche « Mets à jour l’application. », c’est le moment.
            </li>
            <li>L’app n’est pas sur Google Play pour l’instant : c’est normal qu’Android te le signale.</li>
          </ul>
        </section>

        <Link href="/" className="text-center text-amber-300 underline">
          Jouer directement dans le navigateur
        </Link>
      </div>
    </main>
  );
}
