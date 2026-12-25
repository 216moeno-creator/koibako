# PublicリポジトリのWIF認証テスト準備

このブランチでは、GitHub OIDCによるGoogle Cloud WIF認証テストだけを実行可能にしています。`production-backup-wif.yml`はPublicリポジトリで常に停止し、Google認証、Auth export、Firestore読み取り、Artifact保存を行いません。

## 反映したファイル

- `.github/workflows/wif-auth-smoke.yml`
- `.github/workflows/production-backup-wif.yml`
- `scripts/backup-firestore-wif.mjs`

## スマートフォンでの操作

1. GitHubのリポジトリ画面でこのブランチを開き、Actionsタブを選びます。
2. **WIF auth smoke test**を選択し、**Run workflow**を実行します。
3. 実行結果だけを確認します。PASSでもユーザーデータは読み取りません。
4. `backup-readonly@koibako-production.iam.gserviceaccount.com`以外の主体、Project ID不一致、Firestoreメタデータ権限不足、WIF条件不一致の場合は失敗します。

Repository Secret、サービスアカウントJSON、暗号化パスフレーズは、認証テストだけなら不要です。通常チャットへ入力しないでください。

## バックアップについて

PublicリポジトリではバックアップWorkflowを実行しないでください。暗号化済みでもGitHub Actions Artifactの閲覧範囲を安全な専用保管先として扱えないためです。現Workflowは誤操作しても最初のステップで停止します。

バックアップを再開するには、PublicリポジトリへArtifactを保存しない別の保管先を、追加課金の有無とアクセス範囲を確認したうえで別途承認する必要があります。現在はサービスアカウントJSON鍵の発行、権限拡張、公開API新設、Cloud Shellの利用を行いません。
