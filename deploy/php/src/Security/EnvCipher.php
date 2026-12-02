<?php

declare(strict_types=1);

namespace Panel\Security;

use RuntimeException;

final class EnvCipher
{
    private const CIPHER = 'aes-256-gcm';
    private string $key;

    public function __construct(string $keyFilePath)
    {
        if (!is_file($keyFilePath) || !is_readable($keyFilePath)) {
            throw new RuntimeException('Chave mestra AES-256-GCM nao encontrada fora do webroot.');
        }
        $raw = trim((string) file_get_contents($keyFilePath));
        $decoded = base64_decode($raw, true);
        if ($decoded === false || strlen($decoded) !== 32) {
            $this->key = hash('sha256', $raw, true);
        } else {
            $this->key = $decoded;
        }
    }

    public function encrypt(string $plaintext): string
    {
        if ($plaintext === '') {
            return '';
        }
        $iv = random_bytes(12);
        $tag = '';
        $ciphertext = openssl_encrypt(
            $plaintext,
            self::CIPHER,
            $this->key,
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );
        if ($ciphertext === false) {
            throw new RuntimeException('Falha ao criptografar conteudo .env.');
        }

        return implode(':', [
            'v1',
            base64_encode($iv),
            base64_encode($tag),
            base64_encode($ciphertext),
        ]);
    }

    public function decrypt(string $payload): string
    {
        if ($payload === '') {
            return '';
        }
        $parts = explode(':', $payload);
        if (count($parts) !== 4 || $parts[0] !== 'v1') {
            throw new RuntimeException('Formato de payload criptografado invalido.');
        }
        $iv = base64_decode($parts[1], true);
        $tag = base64_decode($parts[2], true);
        $ciphertext = base64_decode($parts[3], true);
        if ($iv === false || $tag === false || $ciphertext === false) {
            throw new RuntimeException('Payload base64 corrompido.');
        }

        $plaintext = openssl_decrypt(
            $ciphertext,
            self::CIPHER,
            $this->key,
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );
        if ($plaintext === false) {
            throw new RuntimeException('Falha na autenticacao GCM do segredo.');
        }

        return $plaintext;
    }
}
